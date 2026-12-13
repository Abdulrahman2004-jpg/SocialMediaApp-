import { NextFunction, Request, Response, Router } from "express";
import postService from "./post.service";
import validationMid from "../../shared/middlewares/validation";
import { createPostSchema, postIdSchema, updatePostSchema } from "./post.validation";
import multerCloud from "../../shared/middlewares/multer.cloud";
import { MimeEnum, StorageEnum } from "../../shared/enums/multer.enum";
import authMiddleware from "../../shared/middlewares/authentication";
import commentRouter from "../comments/comment.controller";

const postRouter = Router();

const syncFilesWithBody = (req: Request, _res: Response, next: NextFunction) => {
    if (Array.isArray(req.files) && req.files.length) {
        req.body = req.body || {};
        req.body.attachments = req.files;
    }
    next();
};

postRouter.use("/:postId/comments{/:commentId/reply}", commentRouter);

// Static routes MUST be defined before /:postId
postRouter.post(
    "/createPost",
    authMiddleware,
    multerCloud({ storage_type: StorageEnum.memory, file_type: [...MimeEnum.images, ...MimeEnum.videos] }).array("attachments"),
    syncFilesWithBody,
    validationMid(createPostSchema),
    postService.createPost
);

postRouter.get(
    "/getPosts",
    authMiddleware,
    postService.getPosts
);

postRouter.put(
    "/updatePost/:postId",
    authMiddleware,
    multerCloud({ storage_type: StorageEnum.memory, file_type: [...MimeEnum.images, ...MimeEnum.videos] }).array("attachments"),
    syncFilesWithBody,
    validationMid(updatePostSchema),
    postService.updatePost
);

postRouter.get(
    "/:postId",
    authMiddleware,
    validationMid(postIdSchema),
    postService.getPostById
);

postRouter.delete(
    "/:postId",
    authMiddleware,
    validationMid(postIdSchema),
    postService.deletePost
);

export default postRouter;
