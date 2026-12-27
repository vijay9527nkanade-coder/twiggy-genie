export const DIET_TYPES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type DietType = (typeof DIET_TYPES)[number];

export const KNOWN_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "fish",
  "sesame",
] as const;
export type KnownAllergen = (typeof KNOWN_ALLERGENS)[number];

export const ALLERGEN_ALIASES: Record<string, KnownAllergen> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongfali: "peanut",
  shengdana: "peanut",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  kaju: "tree_nut",
  badam: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
  pista: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  ghee: "dairy",
  paneer: "dairy",
  cream: "dairy",
  curd: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  oyster: "shellfish",
  fish: "fish",
  seafood: "shellfish",
  sesame: "sesame",
  til: "sesame",
};

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ACTIVE_ORDER_FLOW: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_SECONDS = 5 * 60; // 5 minutes
export const DELIVERY_FEE_BASE_INR = 25;
export const DELIVERY_FEE_PER_KM_INR = 8;
export const TAX_RATE = 0.05; // 5% GST on food

export const CITY_COORDINATES: Record<
  string,
  { lat: number; lng: number; defaultAddress: string }
> = {
  Bengaluru: {
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "Indiranagar 100 Feet Road, Bengaluru",
  },
  Mumbai: {
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "Bandra West, Hill Road, Mumbai",
  },
  Delhi: {
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "Connaught Place, New Delhi",
  },
  Hyderabad: {
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "Jubilee Hills, Road No. 36, Hyderabad",
  },
  Pune: {
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "Koregaon Park, Lane 7, Pune",
  },
  Chennai: {
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "T. Nagar, Usman Road, Chennai",
  },
};

export const CITY_LOCALITIES: Record<
  string,
  Array<{ keywords: string[]; lat: number; lng: number }>
> = {
  Bengaluru: [
    { keywords: ["indiranagar"], lat: 12.9784, lng: 77.6408 },
    { keywords: ["koramangala"], lat: 12.9352, lng: 77.6245 },
    { keywords: ["whitefield"], lat: 12.9698, lng: 77.75 },
    { keywords: ["hsr", "hsr layout"], lat: 12.9116, lng: 77.6389 },
    { keywords: ["jayanagar"], lat: 12.9308, lng: 77.5838 },
    { keywords: ["malleshwaram", "malleswaram"], lat: 13.0031, lng: 77.5643 },
    { keywords: ["hebbal"], lat: 13.0358, lng: 77.597 },
    { keywords: ["electronic city"], lat: 12.8452, lng: 77.6602 },
    { keywords: ["mg road", "brigade"], lat: 12.9756, lng: 77.6066 },
  ],
  Mumbai: [
    { keywords: ["bandra"], lat: 19.0596, lng: 72.8295 },
    { keywords: ["andheri"], lat: 19.1136, lng: 72.8697 },
    { keywords: ["powai"], lat: 19.1176, lng: 72.906 },
    { keywords: ["colaba", "fort"], lat: 18.9067, lng: 72.8147 },
    { keywords: ["dadar"], lat: 19.0178, lng: 72.8478 },
    { keywords: ["juhu"], lat: 19.0988, lng: 72.8264 },
    { keywords: ["lower parel", "worli"], lat: 18.9986, lng: 72.8295 },
    { keywords: ["malad", "goregaon"], lat: 19.1874, lng: 72.8484 },
  ],
  Delhi: [
    { keywords: ["connaught", "cp"], lat: 28.6315, lng: 77.2167 },
    { keywords: ["saket"], lat: 28.5245, lng: 77.2066 },
    { keywords: ["hauz khas"], lat: 28.5494, lng: 77.2001 },
    { keywords: ["dwarka"], lat: 28.5921, lng: 77.046 },
    { keywords: ["rohini"], lat: 28.7495, lng: 77.0565 },
    { keywords: ["karol bagh"], lat: 28.6519, lng: 77.1909 },
    { keywords: ["lajpat"], lat: 28.5677, lng: 77.2433 },
    { keywords: ["vasant"], lat: 28.5203, lng: 77.1615 },
  ],
  Hyderabad: [
    { keywords: ["jubilee hills"], lat: 17.4326, lng: 78.4071 },
    { keywords: ["banjara hills"], lat: 17.4126, lng: 78.4482 },
    { keywords: ["gachibowli"], lat: 17.4401, lng: 78.3489 },
    { keywords: ["madhapur", "hitech", "hitec"], lat: 17.4486, lng: 78.3908 },
    { keywords: ["secunderabad"], lat: 17.4399, lng: 78.4983 },
    { keywords: ["kukatpally"], lat: 17.4948, lng: 78.3996 },
  ],
  Pune: [
    { keywords: ["koregaon", "kp"], lat: 18.5362, lng: 73.894 },
    { keywords: ["hinjewadi"], lat: 18.5912, lng: 73.7389 },
    { keywords: ["kothrud"], lat: 18.5074, lng: 73.8077 },
    { keywords: ["viman nagar"], lat: 18.5679, lng: 73.9143 },
    { keywords: ["baner", "balewadi"], lat: 18.559, lng: 73.7868 },
    { keywords: ["shivajinagar", "deccan"], lat: 18.5308, lng: 73.8475 },
    { keywords: ["wakad"], lat: 18.5987, lng: 73.7647 },
  ],
  Chennai: [
    { keywords: ["t nagar", "t. nagar"], lat: 13.0418, lng: 80.2341 },
    { keywords: ["adyar"], lat: 13.0012, lng: 80.2565 },
    { keywords: ["velachery"], lat: 12.9815, lng: 80.218 },
    { keywords: ["anna nagar"], lat: 13.085, lng: 80.2101 },
    { keywords: ["omr", "sholinganallur"], lat: 12.901, lng: 80.2279 },
    { keywords: ["mylapore"], lat: 13.0339, lng: 80.2619 },
  ],
};

export const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
] as const;

export const SESSION_COOKIE_NAME = "twiggy_session";
export const AUTH_TOKEN_TTL_DAYS = 30;
export const EVAL_TOKEN_TTL_HOURS = 24;
