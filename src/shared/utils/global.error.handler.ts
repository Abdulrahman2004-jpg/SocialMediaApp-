import type { Request, Response, NextFunction } from "express";
import { redactSecrets } from "../../config/config.service";

export class AppError extends Error {
    public readonly details?: unknown;

    constructor(public message: any, public status_code: number = 500) {
        const text = typeof message === "string" ? message : "Validation error";
        super(text);
        this.name = "AppError";
        this.message = message;
        this.status_code = status_code;
        if (typeof message !== "string") {
            this.details = message;
        }
    }
}

interface ErrorLike {
    name?: string;
    message?: unknown;
    status_code?: number;
    code?: number | string;
    path?: string;
    keyValue?: Record<string, unknown>;
    errors?: Record<string, { message?: string }>;
    stack?: string;
}

export const global_error_handler = (
    error: ErrorLike,
    _req: Request,
    res: Response,
    _next: NextFunction
) => {
    let statusCode = error.status_code || 500;
    let message: unknown = error.message || "Internal server error";

    // JWT errors -> 401 Unauthorized
    if (error.name === "TokenExpiredError") {
        statusCode = 401;
        message = "Token has expired, please sign in again";
    } else if (error.name === "JsonWebTokenError" || error.name === "NotBeforeError") {
        statusCode = 401;
        message = "Invalid authentication token";
    }
    // Mongoose invalid ObjectId / type cast -> 400 Bad Request
    else if (error.name === "CastError") {
        statusCode = 400;
        message = error.path ? `Invalid value for ${error.path}` : "Invalid identifier format";
    }
    // Mongoose schema validation error -> 400 Bad Request
    else if (error.name === "ValidationError" && error.errors) {
        statusCode = 400;
        message = Object.values(error.errors)
            .map((e) => e.message)
            .filter(Boolean)
            .join(", ") || "Validation failed";
    }
    // MongoDB duplicate key error -> 409 Conflict
    else if (error.code === 11000) {
        statusCode = 409;
        const fields = error.keyValue ? Object.keys(error.keyValue).join(", ") : "field";
        message = `Duplicate value for ${fields}`;
    }
    // Multer upload errors -> 400 Bad Request
    else if (error.name === "MulterError") {
        statusCode = 400;
        message = error.code === "LIMIT_FILE_SIZE"
            ? "Uploaded file exceeds the maximum allowed size"
            : String(error.message || "File upload error");
    }

    // Log unexpected server errors safely (never expose stack traces to API clients)
    if (statusCode >= 500) {
        const logMsg = typeof message === "string" ? message : JSON.stringify(message);
        console.error(`[error ${statusCode}] ${redactSecrets(logMsg)}`);
        if (!(error instanceof AppError)) {
            message = "Internal server error";
        }
    }

    res.status(statusCode).json({
        message,
        status: statusCode,
    });
};
