import crypto from "node:crypto";
import nodemailer from "nodemailer";
import * as configService from "../../../config/config.service";
import Mail from "nodemailer/lib/mailer";
import { AppError } from "../global.error.handler";

// Call this BEFORE doing any work that ends in an email, so the client gets a clear error right away.
export const assertEmailConfigured = () => {
    if (!configService.EMAIL_CONFIGURED) {
        throw new AppError("Email service is not configured (APPE_MAIL / SENDING_EMAIL_PASSWORD): sign-up and OTP emails are unavailable", 503);
    }
};

export const sendEmail = async (mailOptions: Mail.Options ) => {
    assertEmailConfigured();
    // Create a transporter using Ethereal test credentials.
    // For production, replace with your actual SMTP server details.
    const transporter = nodemailer.createTransport({
        //service: "gmail", // you can user service or handel it manulay like the next 3 lines (host,port,secure)
        host: "smtp.gmail.com",
        port: 587,
        secure: false, // Use true for port 465, false for port 587
        auth: {
            user: configService.APPE_MAIL,
            pass: configService.SENDING_EMAIL_PASSWORD, 
        },
        tls: {
        rejectUnauthorized: false
        }
    });

    // Send an email using async/await
    const info = await transporter.sendMail({
        from: `"ConnectHub" <${configService.APPE_MAIL}>`,
        ...mailOptions
    });


    return info.accepted.length > 0 ? true : false;
};

export const generateOTP = async () => {
    return crypto.randomInt(100000, 1000000);
};
