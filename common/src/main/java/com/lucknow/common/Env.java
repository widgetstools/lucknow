package com.lucknow.common;

/** Reads configuration from environment variables, with defaults that match the local Docker stack. */
public final class Env {
    public static String str(String key, String def) {
        String v = System.getenv(key);
        return v == null || v.isBlank() ? def : v;
    }

    public static int integer(String key, int def) {
        return Integer.parseInt(str(key, Integer.toString(def)));
    }

    public static double dbl(String key, double def) {
        return Double.parseDouble(str(key, Double.toString(def)));
    }

    public static String kafkaBootstrap() { return str("KAFKA_BOOTSTRAP", "localhost:19092"); }
    public static String mongoUri() { return str("MONGO_URI", "mongodb://localhost:27017"); }
    public static String mongoDb() { return str("MONGO_DB", "lucknow"); }

    private Env() {}
}
