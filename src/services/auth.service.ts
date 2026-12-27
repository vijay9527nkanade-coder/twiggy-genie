import crypto from "node:crypto";
import {
  AUTH_TOKEN_TTL_DAYS,
  CITY_COORDINATES,
  CITY_LOCALITIES,
  DIET_TYPES,
  EVAL_TOKEN_TTL_HOURS,
  SESSION_COOKIE_NAME,
  type DietType,
} from "@/lib/constants";
import { query, withTransaction } from "@/lib/db";
import { extractBearerToken, extractCookie } from "@/lib/http";
import { AppError, type UserProfile } from "@/lib/types";
import { normalizeAllergenList } from "./guardrails.service";

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number | null;
  is_eval: boolean;
  created_at: Date;
  updated_at: Date;
}

function mapUser(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    address: row.address,
    city: row.city,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: row.allergens ?? [],
    defaultBudget: row.default_budget,
    isEval: row.is_eval,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateOpaqueToken(prefix = "tg"): string {
  return `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function resolveCityCoords(
  city?: string,
  address?: string
): {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
} {
  const match = city
    ? Object.keys(CITY_COORDINATES).find(
        (c) => c.toLowerCase() === city.trim().toLowerCase()
      )
    : undefined;
  const resolvedCity = match ?? "Bengaluru";
  const base = CITY_COORDINATES[resolvedCity];

  if (address && address.trim()) {
    const addrLower = address.toLowerCase();
    const localities = CITY_LOCALITIES[resolvedCity] ?? [];
    for (const loc of localities) {
      if (loc.keywords.some((kw) => addrLower.includes(kw))) {
        return {
          city: resolvedCity,
          lat: loc.lat,
          lng: loc.lng,
          defaultAddress: base.defaultAddress,
        };
      }
    }
  }

  return { city: resolvedCity, ...base };
}

function normalizeDiet(raw: unknown): DietType {
  if (typeof raw !== "string") return "veg";
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (cleaned === "jain") return "jain";
  if (cleaned === "veg" || cleaned === "vegetarian") return "veg";
  if (cleaned === "eggetarian" || cleaned === "egg") return "eggetarian";
  if (cleaned === "nonveg" || cleaned === "nonvegetarian") return "nonveg";
  throw new AppError(
    "VALIDATION_ERROR",
    `Invalid diet "${raw}". Allowed: ${DIET_TYPES.join(", ")}`,
    400
  );
}

async function issueTokenForUser(
  userId: string,
  label: string,
  ttlHours: number
): Promise<{ token: string; expiresAt: string }> {
  const token = generateOpaqueToken(label === "eval" ? "tgeval" : "tg");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await query(
    `INSERT INTO auth_tokens (user_id, token_hash, label, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokenHash, label, expiresAt]
  );

  return { token, expiresAt: expiresAt.toISOString() };
}

export async function signUp(input: {
  email: string;
  password: string;
  name?: string;
  city?: string;
  address?: string;
  diet?: string;
  allergens?: unknown;
  defaultBudget?: number | null;
}): Promise<{ user: UserProfile; token: string; expiresAt: string }> {
  const email = input.email?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError("VALIDATION_ERROR", "A valid email address is required.", 400);
  }
  if (!input.password || input.password.length < 8) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Password must be at least 8 characters long.",
      400
    );
  }

  const cityInfo = resolveCityCoords(input.city, input.address);
  const diet = normalizeDiet(input.diet ?? "veg");
  const allergens = normalizeAllergenList(input.allergens ?? []);
  const name = input.name?.trim() || email.split("@")[0];
  const address = input.address?.trim() || cityInfo.defaultAddress;
  const defaultBudget =
    input.defaultBudget === null || input.defaultBudget === undefined
      ? null
      : Number(input.defaultBudget);

  if (defaultBudget !== null && (!Number.isFinite(defaultBudget) || defaultBudget <= 0)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "defaultBudget must be a positive number.",
      400
    );
  }

  const passwordHash = hashPassword(input.password);

  try {
    const user = await withTransaction(async (client) => {
      const result = await client.query<UserRow>(
        `INSERT INTO users (email, password_hash, name, address, city, lat, lng, diet, allergens, default_budget)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          email,
          passwordHash,
          name,
          address,
          cityInfo.city,
          cityInfo.lat,
          cityInfo.lng,
          diet,
          allergens,
          defaultBudget ? Math.round(defaultBudget) : null,
        ]
      );
      const u = result.rows[0];
      await client.query(`INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [
        u.id,
      ]);
      await client.query(
        `INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [u.id]
      );
      return mapUser(u);
    });

    const { token, expiresAt } = await issueTokenForUser(
      user.id,
      "session",
      AUTH_TOKEN_TTL_DAYS * 24
    );
    return { user, token, expiresAt };
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr.code === "23505") {
      throw new AppError("EMAIL_TAKEN", "An account with this email already exists.", 409);
    }
    throw err;
  }
}

export async function logIn(input: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile; token: string; expiresAt: string }> {
  const email = input.email?.trim().toLowerCase();
  if (!email || !input.password) {
    throw new AppError("VALIDATION_ERROR", "Email and password are required.", 400);
  }

  const result = await query<UserRow>(`SELECT * FROM users WHERE email = $1`, [email]);
  const row = result.rows[0];
  if (!row || !verifyPassword(input.password, row.password_hash)) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const { token, expiresAt } = await issueTokenForUser(
    row.id,
    "session",
    AUTH_TOKEN_TTL_DAYS * 24
  );
  return { user: mapUser(row), token, expiresAt };
}

export async function createEvalUserAndToken(input: {
  diet?: string;
  allergens?: unknown;
  city?: string;
  budget?: number | null;
  address?: string;
  name?: string;
}): Promise<{ user: UserProfile; token: string; expiresAt: string }> {
  const cityInfo = resolveCityCoords(input.city, input.address);
  const diet = normalizeDiet(input.diet ?? "veg");
  const allergens = normalizeAllergenList(input.allergens ?? []);
  const budget =
    input.budget === null || input.budget === undefined ? null : Number(input.budget);

  if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
    throw new AppError("VALIDATION_ERROR", "budget must be a positive number.", 400);
  }

  const unique = crypto.randomBytes(6).toString("hex");
  const email = `eval-${unique}@twiggy-genie.local`;
  const passwordHash = hashPassword(crypto.randomBytes(24).toString("hex"));
  const name = input.name?.trim() || `Eval User (${diet})`;
  const address = input.address?.trim() || cityInfo.defaultAddress;

  const user = await withTransaction(async (client) => {
    const result = await client.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, address, city, lat, lng, diet, allergens, default_budget, is_eval)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
       RETURNING *`,
      [
        email,
        passwordHash,
        name,
        address,
        cityInfo.city,
        cityInfo.lat,
        cityInfo.lng,
        diet,
        allergens,
        budget ? Math.round(budget) : null,
      ]
    );
    const u = result.rows[0];
    await client.query(`INSERT INTO carts (user_id) VALUES ($1)`, [u.id]);
    await client.query(`INSERT INTO user_preferences (user_id) VALUES ($1)`, [u.id]);
    return mapUser(u);
  });

  const { token, expiresAt } = await issueTokenForUser(
    user.id,
    "eval",
    EVAL_TOKEN_TTL_HOURS
  );
  return { user, token, expiresAt };
}

export async function verifyToken(rawToken: string): Promise<UserProfile | null> {
  if (!rawToken || rawToken.length < 10) return null;
  const tokenHash = hashToken(rawToken);
  const result = await query<UserRow>(
    `SELECT u.*
     FROM auth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1
       AND t.revoked_at IS NULL
       AND t.expires_at > NOW()`,
    [tokenHash]
  );
  if (!result.rows[0]) return null;
  return mapUser(result.rows[0]);
}

export async function revokeToken(rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await query(
    `UPDATE auth_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [tokenHash]
  );
}

export async function createApiTokenForUser(
  userId: string,
  label = "mcp-token"
): Promise<{ token: string; expiresAt: string }> {
  return issueTokenForUser(userId, label, AUTH_TOKEN_TTL_DAYS * 24);
}

export async function requireUserFromRequest(request: Request): Promise<{
  user: UserProfile;
  token: string;
}> {
  const bearer = extractBearerToken(request);
  const cookieToken = extractCookie(request, SESSION_COOKIE_NAME);
  const token = bearer ?? cookieToken;
  if (!token) {
    throw new AppError("UNAUTHENTICATED", "Authentication token required.", 401);
  }
  const user = await verifyToken(token);
  if (!user) {
    throw new AppError("UNAUTHENTICATED", "Invalid or expired authentication token.", 401);
  }
  return { user, token };
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const result = await query<UserRow>(`SELECT * FROM users WHERE id = $1`, [userId]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}

export async function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    address?: string;
    city?: string;
    diet?: string;
    allergens?: unknown;
    defaultBudget?: number | null;
  }
): Promise<UserProfile> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<UserRow>(
      `SELECT * FROM users WHERE id = $1 FOR UPDATE`,
      [userId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError("NOT_FOUND", "User not found.", 404);
    }

    const name = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
    const city =
      patch.city !== undefined
        ? resolveCityCoords(patch.city).city
        : existing.city;
    const address =
      patch.address !== undefined
        ? patch.address.trim() || existing.address
        : patch.city !== undefined && patch.city.toLowerCase() !== existing.city.toLowerCase()
          ? resolveCityCoords(patch.city).defaultAddress
          : existing.address;
    const cityInfo = resolveCityCoords(city, address);
    const diet = patch.diet !== undefined ? normalizeDiet(patch.diet) : existing.diet;
    const allergens =
      patch.allergens !== undefined
        ? normalizeAllergenList(patch.allergens)
        : existing.allergens;
    const defaultBudget =
      patch.defaultBudget === undefined
        ? existing.default_budget
        : patch.defaultBudget === null
          ? null
          : Math.round(Number(patch.defaultBudget));

    if (defaultBudget !== null && (!Number.isFinite(defaultBudget) || defaultBudget <= 0)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "defaultBudget must be a positive number.",
        400
      );
    }

    const safetyOrAddressChanged =
      diet !== existing.diet ||
      address !== existing.address ||
      JSON.stringify([...allergens].sort()) !== JSON.stringify([...existing.allergens].sort());

    const updated = await client.query<UserRow>(
      `UPDATE users
       SET name = $2, address = $3, city = $4, lat = $5, lng = $6,
           diet = $7, allergens = $8, default_budget = $9, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        userId,
        name,
        address,
        cityInfo.city,
        cityInfo.lat,
        cityInfo.lng,
        diet,
        allergens,
        defaultBudget,
      ]
    );

    if (safetyOrAddressChanged) {
      await client.query(
        `UPDATE order_confirmations
         SET voided_at = NOW()
         WHERE user_id = $1 AND used_at IS NULL AND voided_at IS NULL`,
        [userId]
      );
      await client.query(
        `UPDATE chat_sessions
         SET pending_confirmation_id = NULL,
             pending_user_approved = FALSE,
             pending_high_value_approved = FALSE,
             updated_at = NOW()
         WHERE user_id = $1`,
        [userId]
      );
    }

    return mapUser(updated.rows[0]);
  });
}
