import { Router } from "express";
import rateLimit from "express-rate-limit";
import authService from "./auth.service";
import validationMid from "../../shared/middlewares/validation";
import authMiddleware from "../../shared/middlewares/authentication";
import chatRouter from "../chat/chat.controller";
import {
  signUpSchema,
  signInSchema,
  confirmEmail_schema,
  resendEmail_schema,
  refreshTokenSchema,
  logoutSchema,
} from "./auth.validation";

const authRouter = Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many authentication attempts, please try again later", status: 429 },
});

authRouter.use("/:userId/chat", chatRouter);

authRouter.post("/signUp", authRateLimiter, validationMid(signUpSchema), authService.signUp);
authRouter.post("/signIn", authRateLimiter, validationMid(signInSchema), authService.signIn);
authRouter.post("/confirm_email", authRateLimiter, validationMid(confirmEmail_schema), authService.confirmEmail);
authRouter.post("/resend_email", authRateLimiter, validationMid(resendEmail_schema), authService.resendEmail);
authRouter.post("/signInWithGoogle", authRateLimiter, authService.signUpWithGmail);
authRouter.post("/refresh", authRateLimiter, validationMid(refreshTokenSchema), authService.refreshToken);
authRouter.post("/logout", authMiddleware, validationMid(logoutSchema), authService.logout);

export default authRouter;
