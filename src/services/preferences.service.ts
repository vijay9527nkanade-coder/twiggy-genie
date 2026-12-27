import { query } from "@/lib/db";

export interface UserPreferences {
  preferredCuisines: string[];
  preferredSpiceMin: number | null;
  preferredSpiceMax: number | null;
  favoriteDishes: string[];
  notes: string[];
}

export async function getUserPreferences(userId: string): Promise<UserPreferences> {
  await query(
    `INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
  const res = await query<{
    preferred_cuisines: string[];
    preferred_spice_min: number | null;
    preferred_spice_max: number | null;
    favorite_dishes: string[];
    notes: string[];
  }>(`SELECT * FROM user_preferences WHERE user_id = $1`, [userId]);

  const row = res.rows[0];
  return {
    preferredCuisines: row?.preferred_cuisines ?? [],
    preferredSpiceMin: row?.preferred_spice_min ?? null,
    preferredSpiceMax: row?.preferred_spice_max ?? null,
    favoriteDishes: row?.favorite_dishes ?? [],
    notes: Array.isArray(row?.notes) ? row.notes : [],
  };
}

export async function learnPreferencesFromOrder(
  userId: string,
  cuisine: string,
  dishes: Array<{ name: string; spice_level?: number }>
) {
  const existing = await getUserPreferences(userId);
  const cuisines = [...new Set([cuisine, ...existing.preferredCuisines])].slice(0, 6);
  const favs = [
    ...new Set([...dishes.map((d) => d.name), ...existing.favoriteDishes]),
  ].slice(0, 10);

  await query(
    `UPDATE user_preferences
     SET preferred_cuisines = $2, favorite_dishes = $3, updated_at = NOW()
     WHERE user_id = $1`,
    [userId, cuisines, favs]
  );
}

export async function addPreferenceNote(userId: string, note: string) {
  const trimmed = note.trim();
  if (!trimmed) return;
  const existing = await getUserPreferences(userId);
  const notes = [...new Set([trimmed, ...existing.notes])].slice(0, 12);
  await query(
    `UPDATE user_preferences SET notes = $2::jsonb, updated_at = NOW() WHERE user_id = $1`,
    [userId, JSON.stringify(notes)]
  );
}
