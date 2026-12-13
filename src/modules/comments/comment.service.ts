import { NextFunction, Request, Response } from "express";
import { AppError } from '../../shared/utils/global.error.handler';
import userRepository from '../../database/repositories/user.repository';
import { success_response } from '../../shared/utils/successRes';
import RedisService from '../../shared/services/redis.service';
import { HydratedDocument, Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { S3Service } from '../../shared/services/s3.service';
import { StorageEnum } from '../../shared/enums/multer.enum';
import notificationService from '../../shared/services/notification.service';
import { createCommentDTO } from "./comment.dto";
import CommentRepository from "../../database/repositories/comment.repository";
import PostRepository from "../../database/repositories/post.repository";
import ReactRepository from "../../database/repositories/react.repository";
import { postAvailability } from "../../shared/utils/post.utils";
import { IComment } from "../../database/models/comment.model";
import { IPost } from "../../database/models/post.model";
import { AllowComments_Enum } from "../../shared/enums/post.enum";
import { OnModelEnum } from "../../shared/enums/comment.enum";
import { RoleEnum } from "../../shared/enums/user.enum";

class CommentService {

    private readonly _userModel = new userRepository();
    private readonly _commentModel = new CommentRepository();
    private readonly _postModel = new PostRepository();
    private readonly _reactModel = new ReactRepository();
    private readonly _redisService = RedisService;
    private readonly _s3Service = new S3Service();
    private readonly _notificationService = notificationService;

    createComment = async (req: Request, res: Response, next: NextFunction) => {
        const { content, tags, onModel }: createCommentDTO = req.body;
        const postId = String(req.params.postId);
        const commentId = req.params.commentId ? String(req.params.commentId) : undefined;
        const files = req.files as Express.Multer.File[] | undefined;

        let doc: HydratedDocument<IComment | IPost> | null = null;

        if (onModel == OnModelEnum.Post && !commentId) {
            doc = await this._postModel.findOne({
                filter: {
                    _id: new Types.ObjectId(postId),
                    $or: [...await postAvailability(req)],
                    allowComments: AllowComments_Enum.allow
                }
            });
            if (!doc) throw new AppError("post not found or comments are disabled", 404);
        } else if (onModel == OnModelEnum.Comment && commentId) {
            doc = await this._commentModel.findOne({
                filter: {
                    _id: new Types.ObjectId(commentId),
                    refId: new Types.ObjectId(postId),
                },
                options: {
                    populate: [
                        {
                            path: "refId",
                            match: {
                                $or: [...await postAvailability(req)],
                                allowComments: AllowComments_Enum.allow
                            }
                        }
                    ]
                }
            });
            if (!doc?.refId) {
                throw new AppError("comment not found or you are not allowed to comment on this post", 404);
            }
        }

        if (!doc) {
            throw new AppError("invalid onModel type for this route", 400);
        }

        let mentions: Types.ObjectId[] = [];
        let fcmTokens: string[] = [];

        if (tags?.length) {
            const mentionsTags = await this._userModel.find({
                filter: { _id: { $in: tags } }
            });

            if (tags.length != mentionsTags.length) {
                throw new AppError("invalid tag id", 400);
            }
            if (tags.includes(String(req.user?._id!))) {
                throw new AppError("you can't tag yourself", 400);
            }
            for (const tag of mentionsTags) {
                mentions.push(tag._id);
                (await this._redisService.getFCMs(tag._id)).map((token) => {
                    fcmTokens.push(token);
                });
            }
        }

        let urls: string[] = [];
        const folderId = randomUUID();
        if (files?.length) {
            urls = await this._s3Service.uploadFiles({
                files,
                path: `users/${req?.user?._id}/posts/${doc?.folderId}/comments/${folderId}`,
                store_type: StorageEnum.memory,
            });
        }

        const comment = await this._commentModel.create({
            attachments: urls,
            content: content!,
            createdBy: req?.user?._id!,
            tags: mentions,
            folderId,
            refId: doc._id,
            onModel
        });

        if (!comment) {
            if (urls.length) {
                await this._s3Service.deleteFiles(urls);
            }
            throw new AppError("fail to create comment", 500);
        }

        if (fcmTokens.length) {
            await this._notificationService.sendNotifications({
                userId: req.user!._id,
                tokens: fcmTokens,
                data: {
                    title: `${req?.user?.firstName} mentioned you on a new comment`,
                    body: content || "newComment"
                }
            });
        }

        return success_response({ res, status: 201, message: "comment created successfully", data: comment });
    }

    getComments = async (req: Request, res: Response, next: NextFunction) => {
        const postId = String(req.params.postId);

        const post = await this._postModel.findOne({
            filter: {
                _id: new Types.ObjectId(postId),
                $or: [...await postAvailability(req)],
            }
        });

        if (!post) {
            throw new AppError("post not found", 404);
        }

        const comments = await this._commentModel.paginate({
            page: Number(req.query.page),
            limit: Number(req.query.limit),
            search: {
                refId: post._id,
                onModel: OnModelEnum.Post,
            },
            sort: { createdAt: -1 },
            populate: [
                { path: "createdBy", select: "firstName lastName email profilePic" },
                {
                    path: "replies",
                    populate: { path: "createdBy", select: "firstName lastName profilePic" }
                }
            ]
        });

        return success_response({ res, data: comments });
    }

    updateComment = async (req: Request, res: Response, next: NextFunction) => {
        const commentId = String(req.params.commentId);
        const { content } = req.body as { content: string };

        const comment = await this._commentModel.findById({ id: new Types.ObjectId(commentId) });
        if (!comment) {
            throw new AppError("comment not found", 404);
        }

        if (comment.createdBy.toString() !== req.user!._id.toString()) {
            throw new AppError("you are not authorized to update this comment", 403);
        }

        comment.content = content;
        await comment.save();

        return success_response({ res, message: "comment updated successfully", data: comment });
    }

    deleteComment = async (req: Request, res: Response, next: NextFunction) => {
        const postId = String(req.params.postId);
        const commentId = String(req.params.commentId);

        const comment = await this._commentModel.findById({ id: new Types.ObjectId(commentId) });
        if (!comment) {
            throw new AppError("comment not found", 404);
        }

        const post = await this._postModel.findById({ id: new Types.ObjectId(postId) });
        const isCommentOwner = comment.createdBy.toString() === req.user!._id.toString();
        const isPostOwner = post?.createdBy.toString() === req.user!._id.toString();
        const isAdmin = req.user?.role === RoleEnum.ADMIN;

        if (!isCommentOwner && !isPostOwner && !isAdmin) {
            throw new AppError("you are not authorized to delete this comment", 403);
        }

        // Only call S3 deleteFiles if there are actual attachments
        if (comment.attachments?.length) {
            await this._s3Service.deleteFiles(comment.attachments);
        }

        // Delete replies and reactions on this comment
        const replies = await this._commentModel.find({
            filter: { refId: comment._id, onModel: OnModelEnum.Comment }
        });

        for (const reply of replies) {
            if (reply.attachments?.length) {
                await this._s3Service.deleteFiles(reply.attachments);
            }
            await reply.deleteOne();
        }

        const allIds = [comment._id, ...replies.map((r) => r._id)];
        const reacts = await this._reactModel.find({
            filter: { refId: { $in: allIds }, onModel: OnModelEnum.Comment }
        });
        if (reacts.length) {
            await Promise.all(reacts.map((r) => r.deleteOne()));
        }

        await comment.deleteOne();
        return success_response({ res, message: "comment deleted successfully" });
    }
}

export default new CommentService();
