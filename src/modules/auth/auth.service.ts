import AuthenticationService from '../../shared/services/authentication.service';
import { NextFunction, Request, Response } from "express";
import { AppError } from '../../shared/utils/global.error.handler';
import * as configService from "../../config/config.service";
import { v4 as uuidv4 } from 'uuid';
import userRepository from '../../database/repositories/user.repository';
import { Compare, Hash } from '../../shared/utils/security/hash.security';
import { encrypt } from '../../shared/utils/security/encrypt.security';
import { generateOTP, sendEmail, assertEmailConfigured } from '../../shared/utils/email/send.email';
import { emailTemplate } from '../../shared/utils/email/email.template';
import { eventEmitter } from '../../shared/utils/email/email.events';
import { EventEnum } from '../../shared/enums/event.enum';
import { success_response } from '../../shared/utils/successRes';
import RedisService from '../../shared/services/redis.service';
import { ProviderEnum, RoleEnum } from '../../shared/enums/user.enum';
import { OAuth2Client, TokenPayload } from 'google-auth-library';
import notificationService from '../../shared/services/notification.service';
import { Types } from 'mongoose';
import { signUpSchema_graphQlDTO, updateUserSchema_graphQlDTO } from './auth.dto';

const MAX_CONFIRM_OTP_TRIES = 5;

class AuthService {

    private readonly _userModel = new userRepository();
    private readonly _redisService = RedisService;
    private readonly _authenticationService = AuthenticationService;
    private readonly _notificationService = notificationService;

    private normalizeEmail = (email: string) => email.trim().toLowerCase();

    sendEmailOTP = async ({ email, subject }: { email: string, subject: string }) => {
        assertEmailConfigured();
        const normalizedEmail = this.normalizeEmail(email);

        const otpBlocked = await this._redisService.ttl(this._redisService.blocked_otp({ email: normalizedEmail }));
        if (otpBlocked && otpBlocked > 0) {
            throw new AppError(`you are blocked now, resend otp after ${otpBlocked} seconds`, 429);
        }

        const otpTTL = await this._redisService.ttl(this._redisService.otp_key({ email: normalizedEmail }));
        if (otpTTL && otpTTL > 0) {
            throw new AppError(`you can resend otp after ${otpTTL} seconds`, 429);
        }

        const maxOTP = await this._redisService.get(this._redisService.max_tries_otp({ email: normalizedEmail }));
        if (Number(maxOTP) >= 3) {
            await this._redisService.set({ key: this._redisService.blocked_otp({ email: normalizedEmail }), value: 1, ttl: 60 });
            throw new AppError("you have exceeded the maximum number of tries", 429);
        }

        const OTP = await generateOTP();

        await this._redisService.set({
            key: this._redisService.otp_key({ email: normalizedEmail, subject }),
            value: Hash({ plainText: String(OTP), saltRounds: 12 }),
            ttl: 60 * 5, // 5m
        });
        await this._redisService.del(this._redisService.confirm_tries_otp({ email: normalizedEmail }));
        await this._redisService.incr(this._redisService.max_tries_otp({ email: normalizedEmail }));
        await this._redisService.expire({ key: this._redisService.max_tries_otp({ email: normalizedEmail }), ttl: 60 * 15 });

        eventEmitter.emit(EventEnum.confirmEmail, async () => {
            await sendEmail({
                to: normalizedEmail,
                subject: "Welcome to ConnectHub - verify your account",
                html: emailTemplate(OTP),
            });
        });
    }

    signUp = async (req: Request, res: Response, next: NextFunction) => {
        // Check email configuration BEFORE creating the user so we never leave an orphan user in MongoDB
        assertEmailConfigured();
        const { userName, email, password, age, phone, gender } = req.body;
        const normalizedEmail = this.normalizeEmail(email);

        if (await this._userModel.checkUser(normalizedEmail)) {
            throw new AppError("email already exist", 409);
        }

        // Create the user first, then generate/store OTP and send the verification email
        const user = await this._userModel.create({
            userName,
            email: normalizedEmail,
            password: Hash({ plainText: password }),
            age,
            ...(phone ? { phone: encrypt(phone) } : {}),
            gender
        });

        const otp = await generateOTP();

        await this._redisService.set({
            key: this._redisService.otp_key({ email: normalizedEmail, subject: EventEnum.confirmEmail }),
            value: Hash({ plainText: String(otp), saltRounds: 12 }),
            ttl: 60 * 5, // 5m
        });

        await this._redisService.set({
            key: this._redisService.max_tries_otp({ email: normalizedEmail }),
            value: 1,
            ttl: 60 * 5 * 3,
        });

        eventEmitter.emit(EventEnum.confirmEmail, async () => {
            await sendEmail({
                to: normalizedEmail,
                subject: "Welcome to ConnectHub - verify your account",
                html: emailTemplate(otp)
            });
        });

        return success_response({ res, status: 201, message: "user signup successful", data: { user } });
    }

    signIn = async (req: Request, res: Response, next: NextFunction) => {
        const { email, password, fcm } = req.body;
        const normalizedEmail = this.normalizeEmail(email);

        const user = await this._userModel.findOne({
            filter: { email: normalizedEmail }
        });

        if (!user || !user.password || !Compare({ plainText: String(password), cipherText: String(user.password) })) {
            throw new AppError("invalid email or password", 401);
        }

        if (!user.confirmed) {
            throw new AppError("please confirm your email first", 403);
        }

        const accessJti = uuidv4();
        const refreshJti = uuidv4();

        const accessToken = this._authenticationService.generateToken({
            payload: { id: user.id },
            secretOrPrivateKey: user.role == RoleEnum.USER ? configService.ACCESS_SECRET_KEY_USER! : configService.ACCESS_SECRET_KEY_ADMIN!,
            options: {
                expiresIn: "2h",
                jwtid: accessJti
            }
        });

        const refreshToken = this._authenticationService.generateToken({
            payload: { id: user.id },
            secretOrPrivateKey: user.role == RoleEnum.USER ? configService.REFRESH_SECRET_KEY_USER! : configService.REFRESH_SECRET_KEY_ADMIN!,
            options: {
                expiresIn: "30d",
                jwtid: refreshJti
            }
        });

        if (fcm) {
            await this._redisService.addFCM(user._id, fcm);
            const tokens = await this._redisService.getFCMs(user._id);
            await this._notificationService.sendNotifications({
                userId: user._id,
                tokens,
                data: {
                    title: `Welcome back ${user.firstName}`,
                    body: "Welcome back to ConnectHub."
                }
            });
        }

        return success_response({ res, message: "user signin successful", data: { accessToken, refreshToken } });
    }

    refreshToken = async (req: Request, res: Response, next: NextFunction) => {
        const rawToken = String(req.body.refreshToken || "").trim();
        const token = rawToken.includes(" ") ? rawToken.split(" ").pop()! : rawToken;

        let decoded;
        try {
            decoded = this._authenticationService.verifyToken({
                token,
                secretOrPublicKey: configService.REFRESH_SECRET_KEY_USER!,
            });
        } catch {
            decoded = this._authenticationService.verifyToken({
                token,
                secretOrPublicKey: configService.REFRESH_SECRET_KEY_ADMIN!,
            });
        }

        if (!decoded?.id) {
            throw new AppError("invalid refresh token", 401);
        }

        const user = await this._userModel.findById({ id: decoded.id });
        if (!user || !user.confirmed) {
            throw new AppError("invalid refresh token", 401);
        }

        if (decoded.jti) {
            const revoked = await this._redisService.get(
                this._redisService.revokedToken_key({ userId: new Types.ObjectId(user.id), jti: decoded.jti })
            );
            if (revoked) {
                throw new AppError("refresh token has been revoked", 401);
            }
        }

        const accessToken = this._authenticationService.generateToken({
            payload: { id: user.id },
            secretOrPrivateKey: user.role == RoleEnum.USER ? configService.ACCESS_SECRET_KEY_USER! : configService.ACCESS_SECRET_KEY_ADMIN!,
            options: {
                expiresIn: "2h",
                jwtid: uuidv4()
            }
        });

        return success_response({ res, message: "token refreshed successfully", data: { accessToken } });
    }

    logout = async (req: Request, res: Response, next: NextFunction) => {
        const userId = req.user!._id;
        const decoded = req.decoded;
        const nowSeconds = Math.floor(Date.now() / 1000);

        // 1) Revoke the current accessToken for its remaining lifetime
        if (decoded?.jti) {
            const accessTtl = decoded.exp ? Math.max(1, decoded.exp - nowSeconds) : 60 * 60 * 2;
            await this._redisService.set({
                key: this._redisService.revokedToken_key({ userId, jti: decoded.jti }),
                value: 1,
                ttl: accessTtl,
            });
        }

        // 2) Optionally revoke refreshToken if the client sent it in req.body
        const rawRefreshToken = req.body?.refreshToken ? String(req.body.refreshToken).trim() : "";
        if (rawRefreshToken) {
            const token = rawRefreshToken.includes(" ") ? rawRefreshToken.split(" ").pop()! : rawRefreshToken;
            const refreshSecret = req.user!.role == RoleEnum.USER
                ? configService.REFRESH_SECRET_KEY_USER!
                : configService.REFRESH_SECRET_KEY_ADMIN!;

            const decodedRefresh = this._authenticationService.verifyToken({
                token,
                secretOrPublicKey: refreshSecret,
            });

            if (decodedRefresh.id.toString() !== userId.toString()) {
                throw new AppError("refresh token does not belong to the authenticated user", 403);
            }

            if (decodedRefresh.jti) {
                const refreshTtl = decodedRefresh.exp ? Math.max(1, decodedRefresh.exp - nowSeconds) : 60 * 60 * 24 * 30;
                await this._redisService.set({
                    key: this._redisService.revokedToken_key({ userId, jti: decodedRefresh.jti }),
                    value: 1,
                    ttl: refreshTtl,
                });
            }
        }

        return success_response({ res, message: "logged out successfully" });
    }

    confirmEmail = async (req: Request, res: Response) => {
        const normalizedEmail = this.normalizeEmail(req.body.email);
        const { code } = req.body;

        const otpValue = await this._redisService.get(this._redisService.otp_key({ email: normalizedEmail }));

        if (!otpValue) {
            throw new AppError("otp expired", 400);
        }

        if (!Compare({ plainText: code, cipherText: otpValue })) {
            const triesKey = this._redisService.confirm_tries_otp({ email: normalizedEmail });
            const tries = Number(await this._redisService.incr(triesKey)) || 1;
            if (tries === 1) {
                await this._redisService.expire({ key: triesKey, ttl: 60 * 5 });
            }

            if (tries >= MAX_CONFIRM_OTP_TRIES) {
                await this._redisService.del(this._redisService.otp_key({ email: normalizedEmail }));
                await this._redisService.del(triesKey);
                await this._redisService.set({
                    key: this._redisService.blocked_otp({ email: normalizedEmail }),
                    value: 1,
                    ttl: 60,
                });
                throw new AppError("too many invalid otp attempts, please request a new code after 60 seconds", 429);
            }

            throw new AppError("invalid otp", 400);
        }

        const user = await this._userModel.findOneAndUpdate({
            filter: {
                email: normalizedEmail,
                confirmed: { $ne: true },
            },
            updateData: { confirmed: true },
        });

        if (!user) {
            throw new AppError("user not exist or already confirmed", 404);
        }

        await this._redisService.del(this._redisService.otp_key({ email: normalizedEmail }));
        await this._redisService.del(this._redisService.confirm_tries_otp({ email: normalizedEmail }));
        return success_response({ res, message: "email confirmed successfully" });
    };

    resendEmail = async (req: Request, res: Response) => {
        const normalizedEmail = this.normalizeEmail(req.body.email);

        const user = await this._userModel.findOne({
            filter: {
                email: normalizedEmail,
                confirmed: { $ne: true },
                provider: ProviderEnum.LOCAL,
            },
        });

        if (!user) {
            throw new AppError("user not exist or already confirmed", 404);
        }

        await this.sendEmailOTP({ email: normalizedEmail, subject: EventEnum.confirmEmail });

        return success_response({ res, message: "otp sent successfully" });
    };

    signUpWithGmail = async (req: Request, res: Response) => {
        if (!configService.GOOGLE_CLIENT_ID) {
            throw new AppError("Google OAuth is not configured (GOOGLE_CLIENT_ID)", 503);
        }

        const { idToken } = req.body;
        if (!idToken) {
            throw new AppError("idToken is required", 400);
        }

        const client = new OAuth2Client();
        const ticket = await client.verifyIdToken({
            idToken,
            audience: configService.GOOGLE_CLIENT_ID,
        });
        const payload = ticket.getPayload() as TokenPayload | undefined;
        if (!payload?.email || !payload.email_verified) {
            throw new AppError("Google account email is not verified", 400);
        }

        const normalizedEmail = this.normalizeEmail(payload.email);
        const { name, email_verified } = payload;

        let user = await this._userModel.findOne({ filter: { email: normalizedEmail } });

        if (!user) {
            user = await this._userModel.create({
                email: normalizedEmail,
                userName: name || normalizedEmail.split("@")[0],
                age: 18,
                confirmed: email_verified,
                provider: ProviderEnum.GOOGLE,
            });
        }

        if (user && user.provider == ProviderEnum.LOCAL) {
            throw new AppError("please logIn using the system form", 400);
        }

        const access_token = this._authenticationService.generateToken({
            payload: {
                id: user._id,
                email: user.email,
            },
            secretOrPrivateKey: configService.ACCESS_SECRET_KEY_USER!,
            options: {
                expiresIn: "1d",
                jwtid: uuidv4(),
            },
        });

        return success_response({
            res,
            message: "logged in successfully",
            data: { access_token },
        });
    };


    // ================ graphql ================
    updateUserProfile = async (user: any, updatedData: updateUserSchema_graphQlDTO) => {
        const { firstName, lastName, email, age, phone, gender } = updatedData;
        const updatedUser = await this._userModel.findByIdAndUpdate({
            id: user._id,
            updateData: {
                firstName: firstName ? firstName : user.firstName,
                lastName: lastName ? lastName : user.lastName,
                email: email ? this.normalizeEmail(email) : user.email,
                age: age ? age : user.age,
                phone: phone ? encrypt(phone as string) : user.phone,
                gender: gender ? gender : user.gender,
            }
        });

        return updatedUser;
    }

    deleteUserProfile = async (_id: Types.ObjectId) => {
        const deletedUser = await this._userModel.findOneAndDelete({ filter: { _id } });
        return deletedUser;
    }

    getUsers = async () => {
        const users = await this._userModel.find({ filter: {} });
        if (users.length == 0) {
            throw new AppError("no users found", 404);
        }
        return users;
    }

    getUserById = async (_id: Types.ObjectId) => {
        const user = await this._userModel.findOne({ filter: { _id } });
        if (!user) {
            throw new AppError("user not exist", 404);
        }
        return user;
    }

    signUp_graphQl = async (args: signUpSchema_graphQlDTO) => {
        assertEmailConfigured();
        const { userName, email, password, age, phone, gender } = args;
        const normalizedEmail = this.normalizeEmail(email);

        if (await this._userModel.checkUser(normalizedEmail)) {
            throw new AppError("email already exist", 409);
        }

        const user = await this._userModel.create({
            userName,
            email: normalizedEmail,
            password: Hash({ plainText: password }),
            age,
            ...(phone ? { phone: encrypt(phone as string) } : {}),
            gender
        });

        const otp = await generateOTP();

        await this._redisService.set({
            key: this._redisService.otp_key({ email: normalizedEmail, subject: EventEnum.confirmEmail }),
            value: Hash({ plainText: String(otp), saltRounds: 12 }),
            ttl: 60 * 5, // 5m
        });

        await this._redisService.set({
            key: this._redisService.max_tries_otp({ email: normalizedEmail }),
            value: 1,
            ttl: 60 * 5 * 3,
        });

        eventEmitter.emit(EventEnum.confirmEmail, async () => {
            await sendEmail({
                to: normalizedEmail,
                subject: "Welcome to ConnectHub - verify your account",
                html: emailTemplate(otp)
            });
        });

        return user;
    }
}

export default new AuthService();
