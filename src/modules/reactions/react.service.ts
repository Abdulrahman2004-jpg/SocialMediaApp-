import { NextFunction, Request, Response } from "express";
import notificationService from '../../shared/services/notification.service';
import ReactRepository from "../../database/repositories/react.repository";
import { OnModelEnum } from "../../shared/enums/comment.enum";
import { AppError } from "../../shared/utils/global.error.handler";
import { createReactDTO } from './react.dto';
import redisService from '../../shared/services/redis.service';
import { success_response } from '../../shared/utils/successRes';
import { postAvailability } from '../../shared/utils/post.utils';
import { Types } from "mongoose";
import CommentRepository from "../../database/repositories/comment.repository";
import PostRepository from "../../database/repositories/post.repository";

class ReactService {

    private readonly _reactModel = new ReactRepository();
    private readonly _commentModel = new CommentRepository();
    private readonly _postModel = new PostRepository();
    private readonly _notificationService = notificationService;
    private readonly _redisService = redisService;

    private getReactionSummary = async (refId: Types.ObjectId, onModel: OnModelEnum) => {
        const reactions = await this._reactModel.find({
            filter: { refId, onModel }
        });

        const countsByType: Record<string, number> = {};
        for (const r of reactions) {
            countsByType[r.reactType] = (countsByType[r.reactType] || 0) + 1;
        }

        return {
            totalCount: reactions.length,
            countsByType,
        };
    };

    createReact = async (req: Request, res: Response, next: NextFunction) => {
        const { refId, onModel, reactType } = req.body as createReactDTO;
        const refObjectId = new Types.ObjectId(refId);

        const reactExist = await this._reactModel.findOne({
            filter: { createdBy: req.user?._id, refId: refObjectId, onModel }
        });

        if (reactExist) {
            if (reactType == reactExist.reactType) {
                await reactExist.deleteOne();
                const summary = await this.getReactionSummary(refObjectId, onModel);
                return success_response({ res, message: "react deleted", data: summary });
            } else {
                reactExist.reactType = reactType;
                await reactExist.save();
                const summary = await this.getReactionSummary(refObjectId, onModel);
                return success_response({ res, message: "react updated", data: { reactType, ...summary } });
            }
        }

        let comment;
        let post;

        if (onModel === OnModelEnum.Comment) {
            comment = await this._commentModel.findOne({
                filter: { _id: refObjectId },
                options: {
                    populate: {
                        path: "refId",
                        match: {
                            $or: await postAvailability(req)
                        }
                    }
                }
            });

            if (!comment?.refId) {
                throw new AppError("comment not exist or you not authorized to react", 404);
            }
        } else if (onModel === OnModelEnum.Post) {
            post = await this._postModel.findOne({
                filter: {
                    _id: refObjectId,
                    $or: await postAvailability(req)
                }
            });
            if (!post) {
                throw new AppError("post not exist or you not authorized to react", 404);
            }
        }

        const react = await this._reactModel.create({
            createdBy: req.user?._id!,
            refId: refObjectId,
            onModel,
            reactType
        });

        const userId = post?.createdBy ?? comment?.createdBy;
        if (userId && userId.toString() !== req.user!._id.toString()) {
            await this._notificationService.sendNotifications({
                userId,
                tokens: await this._redisService.getFCMs(userId),
                data: {
                    title: "New Reaction",
                    body: `${req.user!.firstName} reacted to your ${onModel.toLowerCase()}`
                }
            });
        }

        const summary = await this.getReactionSummary(refObjectId, onModel);
        return success_response({ res, status: 201, message: "react created", data: { react, ...summary } });
    }

    getReactions = async (req: Request, res: Response, next: NextFunction) => {
        const onModel = String(req.params.onModel) as OnModelEnum;
        const refObjectId = new Types.ObjectId(String(req.params.refId));

        if (onModel === OnModelEnum.Post) {
            const post = await this._postModel.findOne({
                filter: {
                    _id: refObjectId,
                    $or: await postAvailability(req),
                }
            });
            if (!post) {
                throw new AppError("post not found or not accessible", 404);
            }
        } else if (onModel === OnModelEnum.Comment) {
            const comment = await this._commentModel.findOne({
                filter: { _id: refObjectId },
                options: {
                    populate: {
                        path: "refId",
                        match: { $or: await postAvailability(req) }
                    }
                }
            });
            if (!comment?.refId) {
                throw new AppError("comment not found or not accessible", 404);
            }
        }

        const reactions = await this._reactModel.find({
            filter: { refId: refObjectId, onModel },
            options: {
                populate: [{ path: "createdBy", select: "firstName lastName email profilePic" }],
                sort: { createdAt: -1 }
            }
        });

        const countsByType: Record<string, number> = {};
        for (const r of reactions) {
            countsByType[r.reactType] = (countsByType[r.reactType] || 0) + 1;
        }

        return success_response({
            res,
            data: {
                totalCount: reactions.length,
                countsByType,
                reactions,
            }
        });
    }
}

export default new ReactService();
