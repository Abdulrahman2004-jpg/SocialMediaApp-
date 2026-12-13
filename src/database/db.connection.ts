import mongoose from "mongoose"
import { ONLINE_DB_URL } from "../config/config.service";

export const checkConnectionDB = async () => {
    try {
        // Fail after 10 seconds (instead of the 30 seconds default) when the database is not reachable.
        await mongoose.connect(ONLINE_DB_URL, { serverSelectionTimeoutMS: 10_000 });
    } catch (error) {
        // Do not swallow the error: the server must not start without its database.
        // index.ts prints it (with secrets removed) and stops the process.
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`MongoDB connection failed: ${reason}`, { cause: error });
    }
    console.log("Connected to the database successfully");
}
