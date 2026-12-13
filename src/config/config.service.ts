import { config } from "dotenv";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// When NODE_ENV is not set (for example a plain `npm start`) fall back to "development",
// otherwise dotenv would look for a file called ".env.undefined" and every variable would be empty.
process.env.NODE_ENV = process.env.NODE_ENV || "development";
export const NODE_ENV = process.env.NODE_ENV;

export const ENV_FILE_NAME = `.env.${NODE_ENV}`;
const ENV_FILE_PATH = resolve(ENV_FILE_NAME);
export const ENV_FILE_FOUND = existsSync(ENV_FILE_PATH);

// dotenv never overrides variables that already exist in the real environment (hosting platforms, CI...).
config({
    path: ENV_FILE_PATH,
    quiet: true,
})

export const PORT : number = Number(process.env.PORT) || 4000;
// DB_URL is not used anywhere in the code at the moment. The app connects with ONLINE_DB_URL only.
export const DB_URL : string = process.env.DB_URL!;
export const ONLINE_DB_URL : string = process.env.ONLINE_DB_URL!;

export const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
export const IV_LENGTH = Number(process.env.IV_LENGTH);

export const ACCESS_SECRET_KEY_USER = process.env.ACCESS_SECRET_KEY_USER;
export const REFRESH_SECRET_KEY_USER = process.env.REFRESH_SECRET_KEY_USER;

export const ACCESS_SECRET_KEY_ADMIN = process.env.ACCESS_SECRET_KEY_ADMIN;
export const REFRESH_SECRET_KEY_ADMIN = process.env.REFRESH_SECRET_KEY_ADMIN;

export const CLUDINARY_CLOUD_NAME = process.env.CLUDINARY_CLOUD_NAME;
export const CLUDINARY_API_KEY = process.env.CLUDINARY_API_KEY;
export const CLUDINARY_API_SECRET = process.env.CLUDINARY_API_SECRET;

export const REDIS_URL = process.env.REDIS_URL;

export const PREFIX_USER = process.env.PREFIX_USER;
export const PREFIX_ADMIN = process.env.PREFIX_ADMIN;

export const APPE_MAIL = process.env.APPE_MAIL;
export const SENDING_EMAIL_PASSWORD = process.env.SENDING_EMAIL_PASSWORD;
export const WHITE_LIST = process.env.WHITE_LIST?.split(",")||[];


export const AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID;
export const AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY;
export const AWS_REGION = process.env.AWS_REGION;
export const AWS_S3_BUCKET_NAME = process.env.AWS_S3_BUCKET_NAME;
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;

const isBlank = (value?: string) => !value || !value.trim();

// Optional features: the app starts without them, but the features that need them answer with a clear error.
export const EMAIL_CONFIGURED = !isBlank(APPE_MAIL) && !isBlank(SENDING_EMAIL_PASSWORD);
export const S3_CONFIGURED = !isBlank(AWS_REGION) && !isBlank(AWS_ACCESS_KEY_ID)
    && !isBlank(AWS_SECRET_ACCESS_KEY) && !isBlank(AWS_S3_BUCKET_NAME);

export class ConfigError extends Error {
    constructor(public readonly problems: string[]) {
        super(
            `Invalid configuration (${ENV_FILE_NAME}):\n` +
            problems.map((problem) => `  - ${problem}`).join("\n") +
            `\nFix: set these variables in ${ENV_FILE_NAME} (see .env.example) or in the process environment.`
        );
        this.name = "ConfigError";
    }
}

const REQUIRED_VARIABLES = [
    "ONLINE_DB_URL",
    "REDIS_URL",
    "ACCESS_SECRET_KEY_USER",
    "REFRESH_SECRET_KEY_USER",
    "ACCESS_SECRET_KEY_ADMIN",
    "REFRESH_SECRET_KEY_ADMIN",
    "ENCRYPTION_KEY",
    "IV_LENGTH",
    "PREFIX_USER",
    "PREFIX_ADMIN",
] as const;

/**
 * Checks the configuration the app cannot run without.
 * Throws a ConfigError that lists the problematic variable NAMES only (never their values).
 * Returns warnings for optional features that are not configured.
 */
export const validateConfig = (): string[] => {
    const problems: string[] = [];
    const warnings: string[] = [];

    for (const name of REQUIRED_VARIABLES) {
        if (isBlank(process.env[name])) problems.push(`${name} is missing or empty`);
    }

    const dbUrl = process.env.ONLINE_DB_URL;
    if (!isBlank(dbUrl)) {
        if (!/^mongodb(\+srv)?:\/\//.test(dbUrl!.trim())) {
            problems.push("ONLINE_DB_URL must start with mongodb:// or mongodb+srv://");
        } else if (/[<>]/.test(dbUrl!)) {
            problems.push("ONLINE_DB_URL still contains a <placeholder>, replace it with your real value");
        }
    }

    const redisUrl = process.env.REDIS_URL;
    if (!isBlank(redisUrl) && !/^rediss?:\/\//.test(redisUrl!.trim())) {
        problems.push("REDIS_URL must start with redis:// or rediss://");
    }

    const encryptionKey = process.env.ENCRYPTION_KEY;
    if (!isBlank(encryptionKey) && Buffer.byteLength(encryptionKey!) !== 32) {
        problems.push("ENCRYPTION_KEY must be exactly 32 bytes (32 ASCII characters) for aes-256-cbc");
    }

    if (!isBlank(process.env.IV_LENGTH) && IV_LENGTH !== 16) {
        problems.push("IV_LENGTH must be 16 for aes-256-cbc");
    }

    const port = process.env.PORT;
    if (!isBlank(port) && !(Number.isInteger(Number(port)) && Number(port) >= 1 && Number(port) <= 65535)) {
        problems.push("PORT must be an integer between 1 and 65535");
    }

    if (problems.length) throw new ConfigError(problems);

    if (!ENV_FILE_FOUND) {
        warnings.push(`${ENV_FILE_NAME} was not found: using only the variables of the process environment`);
    }
    if (!EMAIL_CONFIGURED) {
        warnings.push("Email is not configured (APPE_MAIL, SENDING_EMAIL_PASSWORD): sign-up and OTP emails will answer with 503");
    }
    if (!S3_CONFIGURED) {
        warnings.push("AWS S3 is not configured (AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_S3_BUCKET_NAME): file uploads will answer with 503, text-only content still works");
    }
    if (!WHITE_LIST.length) {
        warnings.push("WHITE_LIST is empty: browsers from any origin are blocked by CORS (Postman/curl are not affected)");
    }

    return warnings;
};

/**
 * Removes secret values from a text before it is written to the logs.
 */
export const redactSecrets = (text: string): string => {
    const secrets = [
        process.env.ONLINE_DB_URL, process.env.DB_URL, process.env.REDIS_URL,
        process.env.ACCESS_SECRET_KEY_USER, process.env.REFRESH_SECRET_KEY_USER,
        process.env.ACCESS_SECRET_KEY_ADMIN, process.env.REFRESH_SECRET_KEY_ADMIN,
        process.env.ENCRYPTION_KEY, process.env.SENDING_EMAIL_PASSWORD,
        process.env.AWS_ACCESS_KEY_ID, process.env.AWS_SECRET_ACCESS_KEY,
    ].filter((secret): secret is string => !!secret && secret.length >= 4);

    let safe = text;
    for (const secret of secrets) safe = safe.split(secret).join("[REDACTED]");
    // user:password@ inside any URL
    return safe.replace(/\/\/[^/@\s]+:[^/@\s]+@/g, "//[REDACTED]@");
};
