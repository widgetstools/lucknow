package com.lucknow.common;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.ReplaceOptions;
import org.bson.Document;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Securities master and accounts, stored in MongoDB. The first service to start seeds the defaults;
 * edits made in MongoDB afterwards are kept (seeding only inserts missing records).
 */
public final class RefData {

    public static final List<Security> DEFAULT_SECURITIES = List.of(
            new Security("AAPL", "Apple", "Technology", 0.01, 1, 228.50, 0.28),
            new Security("MSFT", "Microsoft", "Technology", 0.01, 1, 431.20, 0.25),
            new Security("NVDA", "Nvidia", "Technology", 0.01, 1, 142.80, 0.50),
            new Security("GOOGL", "Alphabet", "Communication", 0.01, 1, 176.40, 0.30),
            new Security("AMZN", "Amazon", "Consumer", 0.01, 1, 205.10, 0.32),
            new Security("META", "Meta Platforms", "Communication", 0.01, 1, 588.70, 0.38),
            new Security("TSLA", "Tesla", "Consumer", 0.01, 1, 342.90, 0.60),
            new Security("JPM", "JPMorgan Chase", "Financials", 0.01, 1, 243.60, 0.22),
            new Security("GS", "Goldman Sachs", "Financials", 0.01, 1, 578.30, 0.27),
            new Security("BAC", "Bank of America", "Financials", 0.01, 1, 45.80, 0.26),
            new Security("XOM", "Exxon Mobil", "Energy", 0.01, 1, 118.40, 0.24),
            new Security("CVX", "Chevron", "Energy", 0.01, 1, 158.90, 0.24),
            new Security("JNJ", "Johnson & Johnson", "Health Care", 0.01, 1, 154.70, 0.16),
            new Security("UNH", "UnitedHealth", "Health Care", 0.01, 1, 598.20, 0.25),
            new Security("PFE", "Pfizer", "Health Care", 0.01, 1, 26.30, 0.24),
            new Security("WMT", "Walmart", "Consumer", 0.01, 1, 91.40, 0.18),
            new Security("KO", "Coca-Cola", "Consumer", 0.01, 1, 63.20, 0.14),
            new Security("DIS", "Walt Disney", "Communication", 0.01, 1, 114.60, 0.28),
            new Security("NFLX", "Netflix", "Communication", 0.01, 1, 896.30, 0.40),
            new Security("AMD", "Advanced Micro Devices", "Technology", 0.01, 1, 137.20, 0.48));

    public static final List<Account> DEFAULT_ACCOUNTS = List.of(
            new Account("ACC-ALPHA", "Alpha Fund", 10_000_000, 50_000, 2_000_000, 200_000),
            new Account("ACC-BETA", "Beta Capital", 5_000_000, 20_000, 1_000_000, 100_000),
            new Account("ACC-GAMMA", "Gamma Partners", 2_000_000, 10_000, 500_000, 50_000),
            new Account("BOT-MM", "Market-making bots", 50_000_000, 100_000, 5_000_000, 500_000));

    private final MongoDatabase db;

    public RefData(MongoDatabase db) {
        this.db = db;
    }

    public static MongoClient client() {
        return MongoClients.create(Env.mongoUri());
    }

    /** Inserts any default security or account that is not in MongoDB yet. */
    public void seed() {
        MongoCollection<Document> secs = db.getCollection("securities");
        for (Security s : DEFAULT_SECURITIES) {
            if (secs.find(Filters.eq("_id", s.symbol())).first() == null) {
                secs.replaceOne(Filters.eq("_id", s.symbol()), toDoc(s), new ReplaceOptions().upsert(true));
            }
        }
        MongoCollection<Document> accts = db.getCollection("accounts");
        for (Account a : DEFAULT_ACCOUNTS) {
            if (accts.find(Filters.eq("_id", a.accountId())).first() == null) {
                accts.replaceOne(Filters.eq("_id", a.accountId()), toDoc(a), new ReplaceOptions().upsert(true));
            }
        }
    }

    public Map<String, Security> securities() {
        Map<String, Security> out = new LinkedHashMap<>();
        for (Document d : db.getCollection("securities").find()) {
            Security s = new Security(d.getString("_id"), d.getString("name"), d.getString("sector"),
                    num(d, "tickSize"), (int) num(d, "lotSize"), num(d, "refPrice"), num(d, "volatility"));
            out.put(s.symbol(), s);
        }
        return out;
    }

    public Map<String, Account> accounts() {
        Map<String, Account> out = new LinkedHashMap<>();
        for (Document d : db.getCollection("accounts").find()) {
            Account a = new Account(d.getString("_id"), d.getString("name"), num(d, "startingCash"),
                    (long) num(d, "maxOrderQty"), num(d, "maxOrderNotional"), (long) num(d, "maxPositionQty"));
            out.put(a.accountId(), a);
        }
        return out;
    }

    public static List<String> symbols(Map<String, Security> secs) {
        return new ArrayList<>(secs.keySet());
    }

    private static double num(Document d, String key) {
        return ((Number) d.get(key)).doubleValue();
    }

    private static Document toDoc(Security s) {
        return new Document("_id", s.symbol()).append("name", s.name()).append("sector", s.sector())
                .append("tickSize", s.tickSize()).append("lotSize", s.lotSize())
                .append("refPrice", s.refPrice()).append("volatility", s.volatility());
    }

    private static Document toDoc(Account a) {
        return new Document("_id", a.accountId()).append("name", a.name())
                .append("startingCash", a.startingCash()).append("maxOrderQty", a.maxOrderQty())
                .append("maxOrderNotional", a.maxOrderNotional()).append("maxPositionQty", a.maxPositionQty());
    }
}
