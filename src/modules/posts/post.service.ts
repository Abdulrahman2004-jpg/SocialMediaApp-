import { NextFunction, Request, Response } from "express";
import { AppError } from '../../shared/utils/global.error.handler';
import userRepository from '../../database/repositories/user.repository';
import { success_response } from '../../shared/utils/successRes';
import RedisService from '../../shared/services/redis.service';
import { createPostDTO, updatePostDTO } from './post.dto';
import { Types } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { S3Service } from '../../shared/services/s3.service';
import { StorageEnum } from '../../shared/enums/multer.enum';
import PostRepository from '../../database/repositories/post.repository';
import CommentRepository from '../../database/repositories/comment.repository';
import ReactRepository from '../../database/repositories/react.repository';
import notificationService from '../../shared/services/notification.service';
import { postAvailability } from '../../shared/utils/post.utils';
import { OnModelEnum } from '../../shared/enums/comment.enum';
import { RoleEnum } from '../../shared/enums/user.enum';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

class PostService {

    private readonly _userModel = new userRepository();
    private readonly _postModel = new PostRepository();
    private readonly _commentModel = new CommentRepository();
    private readonly _reactModel = new ReactRepository();
    private readonly _redisService = RedisService;
    private readonly _s3Service = new S3Service();
    private readonly _notificationService = notificationService;

    createPost = async (req: Request, res: Response, next: NextFunction) => {
        const { allowComments, content, tags, availability }: createPostDTO = req.body;
        const files = req.files as Express.Multer.File[] | undefined;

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
                path: `users/${req?.user?._id}/posts/${folderId}`,
                store_type: StorageEnum.memory,
            });
        }

        const post = await this._postModel.create({
            attachments: urls,
            content: content!,
            createdBy: req?.user?._id!,
            tags: mentions,
            folderId,
            availability,
            allowComments
        });

        if (!post) {
            if (urls.length) {
                await this._s3Service.deleteFiles(urls);
            }
            throw new AppError("fail to create post", 500);
        }

        if (fcmTokens.length) {
            await this._notificationService.sendNotifications({
                userId: req.user!._id,
                tokens: fcmTokens,
                data: {
                    title: `${req?.user?.firstName} mentioned you on a new Post`,
                    body: content || "newPost"
                }
            });
        }

        return success_response({ res, status: 201, message: "post created successfully", data: post });
    }

    getPosts = async (req: Request, res: Response, next: NextFunction) => {
        const availability = await postAvailability(req);

        const search: Record<string, unknown> = {
            $or: availability,
        };

        if (typeof req.query.search === "string" && req.query.search.trim()) {
            search.content = {
                $regex: escapeRegex(req.query.search.trim()),
                $options: "i"
            };
        }

        const posts = await this._postModel.paginate({
            page: Number(req.query.page),
            limit: Number(req.query.limit),
            search,
            sort: { createdAt: -1 },
            populate: [
                { path: "createdBy", select: "firstName lastName email profilePic" },
                {
                    path: "comments",
                    match: { onModel: OnModelEnum.Post },
                    populate: [
                        { path: "createdBy", select: "firstName lastName profilePic" },
                        {
                            path: "replies",
                            populate: { path: "createdBy", select: "firstName lastName profilePic" }
                        }
                    ]
                }
            ]
        });

        return success_response({ res, data: posts });
    }

    getPostById = async (req: Request, res: Response, next: NextFunction) => {
        const postId = String(req.params.postId);
        const availability = await postAvailability(req);

        const post = await this._postModel.findOne({
            filter: {
                _id: new Types.ObjectId(postId),
                $or: availability,
            },
            options: {
                populate: [
                    { path: "createdBy", select: "firstName lastName email profilePic" },
                    {
                        path: "comments",
                        match: { onModel: OnModelEnum.Post },
                        populate: [
                            { path: "createdBy", select: "firstName lastName profilePic" },
                            {
                                path: "replies",
                                populate: { path: "createdBy", select: "firstName lastName profilePic" }
                            }
                        ]
                    }
                ]
            }
        });

        if (!post) {
            throw new AppError("post not found", 404);
        }

        const reactions = await this._reactModel.find({
            filter: { refId: post._id, onModel: OnModelEnum.Post }
        });

        const countsByType: Record<string, number> = {};
        for (const r of reactions) {
            countsByType[r.reactType] = (countsByType[r.reactType] || 0) + 1;
        }

        return success_response({
            res,
            data: {
                post,
                reactionsSummary: {
                    totalCount: reactions.length,
                    countsByType,
                }
            }
        });
    }

    updatePost = async (req: Request, res: Response, next: NextFunction) => {
        const { allowComments, content, removeAttachments, tags, removeTags, availability }: updatePostDTO = req.body;
        const postId = String(req.params.postId);
        const files = req.files as Express.Multer.File[] | undefined;

        const post = await this._postModel.findOne({
            filter: {
                _id: new Types.ObjectId(postId),
                createdBy: req.user?._id
            }
        });

        if (!post) {
            throw new AppError("post not found or you are not authorized to update it", 404);
        }

        if (removeAttachments?.length) {
            const isNotValidFiles = removeAttachments.filter((file) => !post.attachments.includes(file));

            if (isNotValidFiles.length) {
                throw new AppError("invalid files, files not exist to delete", 400);
            } else {
                await this._s3Service.deleteFiles(removeAttachments);
            }

            post.attachments = post.attachments.filter((file) => !removeAttachments.includes(file));
        }

        const updateTags = new Set(post.tags?.map(id => id.toString()));
        removeTags?.forEach((tag) => updateTags.delete(tag));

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
                updateTags.add(tag._id.toString());
                (await this._redisService.getFCMs(tag._id)).map((token) => {
                    fcmTokens.push(token);
                });
            }
        }
        post.tags = [...updateTags].map((tag) => new Types.ObjectId(tag));

        if (files?.length) {
            const urls = await this._s3Service.uploadFiles({
                files,
                path: `users/${req?.user?._id}/posts/${post.folderId}`,
                store_type: StorageEnum.memory,
            });
            post.attachments.push(...urls);
        }

        if (fcmTokens.length) {
            await this._notificationService.sendNotifications({
                userId: req.user!._id,
                tokens: fcmTokens,
                data: {
                    title: `${req?.user?.firstName} mentioned you on a Post`,
                    body: content || "updatedPost"
                }
            });
        }

        if (content !== undefined) post.content = content;
        if (availability) post.availability = availability;
        if (allowComments) post.allowComments = allowComments;

        await post.save();
        return success_response({ res, message: "post updated successfully", data: post });
    }

    deletePost = async (req: Request, res: Response, next: NextFunction) => {
        const postId = String(req.params.postId);

        const post = await this._postModel.findById({ id: new Types.ObjectId(postId) });
        if (!post) {
            throw new AppError("post not found", 404);
        }

        const isOwner = post.createdBy.toString() === req.user!._id.toString();
        const isAdmin = req.user?.role === RoleEnum.ADMIN;
        if (!isOwner && !isAdmin) {
            throw new AppError("you are not authorized to delete this post", 403);
        }

        // Only call S3 deleteFiles if there are actual attachments
        if (post.attachments?.length) {
            await this._s3Service.deleteFiles(post.attachments);
        }

        // Clean up comments, replies, and reactions linked to this post
        const postComments = await this._commentModel.find({
            filter: { refId: post._id, onModel: OnModelEnum.Post }
        });
        const commentIds = postComments.map((c) => c._id);

        if (commentIds.length) {
            const replies = await this._commentModel.find({
                filter: { refId: { $in: commentIds }, onModel: OnModelEnum.Comment }
            });
            const allCommentIds = [...commentIds, ...replies.map((r) => r._id)];

            for (const c of [...postComments, ...replies]) {
                if (c.attachments?.length) {
                    await this._s3Service.deleteFiles(c.attachments);
                }
            }

            await Promise.all([
                ...allCommentIds.map((id) => this._commentModel.findOneAndDelete({ filter: { _id: id } })),
                ...allCommentIds.map((id) => this._reactModel.findOneAndDelete({ filter: { refId: id, onModel: OnModelEnum.Comment } })),
            ]);
        }

        const postReacts = await this._reactModel.find({
            filter: { refId: post._id, onModel: OnModelEnum.Post }
        });
        if (postReacts.length) {
            await Promise.all(postReacts.map((r) => r.deleteOne()));
        }

        await post.deleteOne();
        return success_response({ res, message: "post deleted successfully" });
    }
}

export default new PostService();
