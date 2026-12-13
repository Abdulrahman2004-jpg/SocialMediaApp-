import { ACCESS_SECRET_KEY_ADMIN } from './../../config/config.service';
import { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import * as configService from "../../config/config.service";
import { IUser } from "../../database/models/user.model";
import authService from "../services/authentication.service";
import { JwtPayload } from "jsonwebtoken";
import UserRepository from "../../database/repositories/user.repository";
import redisService from "../services/redis.service";
import { AppError } from '../utils/global.error.handler';

declare global {
    namespace Express {
        interface Request {
            user?: IUser;
            decoded?: JwtPayload & { id: string };
        }
    }
}


export const checkUser = async (authorization:string) => {

    const userDBService = new UserRepository();

    if (!authorization) {
        throw new AppError("token is required from the headers", 401);
    }

    const [prefix, token] = authorization.split(" ");
    if (!token) {
        throw new AppError("invalid authorization format", 401);
    }

    let ACCESS_SECRET_KEY = "";
    if (prefix == configService.PREFIX_USER) {
        ACCESS_SECRET_KEY = configService.ACCESS_SECRET_KEY_USER!;
    }
    else if (prefix == configService.PREFIX_ADMIN) {
        ACCESS_SECRET_KEY = configService.ACCESS_SECRET_KEY_ADMIN!;
    }
    else {
        throw new AppError("Invalid prefix", 401);

    }

    const decoded = authService.verifyToken({ token: token!, secretOrPublicKey: ACCESS_SECRET_KEY })

    if (!decoded || !decoded?.id) {
        throw new AppError("invalid token", 401);
    }

    const user = await userDBService.findById({
        id: decoded.id
    })

    if (!user) {
        throw new AppError("invalid token", 401);
    }

    if (decoded.jti) {
        const revokToken = await redisService.get(
            redisService.revokedToken_key({ userId: new Types.ObjectId(user.id), jti: decoded.jti })
        );

        if (revokToken) {
            throw new AppError("invalid revoked token", 401);
        }
    }

    return { user, decoded }
}


const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
    const { authorization } = req.headers

    const data =await checkUser(authorization!)

    req.user = data.user
    req.decoded = { ...data.decoded, id: data.decoded.id.toString() }

    next()
};


export const authMiddleware_graphql = async (authorization: string) => {
    return await checkUser(authorization!)
};

export default authMiddleware;