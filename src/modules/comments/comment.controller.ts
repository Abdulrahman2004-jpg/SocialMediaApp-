import { NextFunction, Request, Response, Router } from "express";
import commentService from "./comment.service";
import validationMid from "../../shared/middlewares/validation";
import {
    createCommentSchema,
    deleteCommentSchema,
    getCommentsSchema,
    updateCommentSchema,
} from "./comment.validation";
import multerCloud from "../../shared/middlewares/multer.cloud";
import { MimeEnum, StorageEnum } from "../../shared/enums/multer.enum";
import authMiddleware from "../../shared/middlewares/authentication";

const commentRouter = Router({ mergeParams: true });

const syncFilesWithBody = (req: Request, _res: Response, next: NextFunction) => {
    if (Array.isArray(req.files) && req.files.length) {
        req.body = req.body || {};
        req.body.attachments = req.files;
    }
    next();
};

commentRouter.use(authMiddleware);

commentRouter.post(
    "/",
    multerCloud({ storage_type: StorageEnum.memory, file_type: [...MimeEnum.images, ...MimeEnum.videos] }).array("attachments"),
    syncFilesWithBody,
    validationMid(createCommentSchema),
    commentService.createComment
);

commentRouter.get(
    "/",
    validationMid(getCommentsSchema),
    commentService.getComments
);

commentRouter.put(
    "/:commentId",
    validationMid(updateCommentSchema),
    commentService.updateComment
);

commentRouter.delete(
    "/:commentId",
    validationMid(deleteCommentSchema),
    commentService.deleteComment
);

export default commentRouter;
