CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rating NUMERIC(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5),
    open_hours TEXT NOT NULL,
    is_open BOOLEAN NOT NULL,
    price_band INTEGER NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
    jain_friendly BOOLEAN NOT NULL,
    spice_level INTEGER NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
    allergens TEXT[] NOT NULL,
    price INTEGER NOT NULL CHECK (price > 0),
    prep_minutes INTEGER NOT NULL CHECK (prep_minutes > 0),
    rating NUMERIC(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5)
);

