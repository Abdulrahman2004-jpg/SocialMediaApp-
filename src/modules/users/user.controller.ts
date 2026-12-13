import { Router } from "express";
import authMiddleware from "../../shared/middlewares/authentication";
import userService from "./user.service";
import multerCloud from "../../shared/middlewares/multer.cloud";
import { MimeEnum, StorageEnum } from "../../shared/enums/multer.enum";

const userRouter = Router();

// Protect all user profile & S3 file routes BEFORE multer parses uploads
userRouter.use(authMiddleware);

userRouter.get("/getProfile", userService.getProfile);

userRouter.post(
    "/upload/attachment",
    multerCloud({
        storage_type: StorageEnum.memory,
        file_type: MimeEnum.images,
    }).single("attachment"),
    userService.uploadAttachment
);

userRouter.post(
    "/upload/large/attachment",
    multerCloud({
        storage_type: StorageEnum.disk,
        file_type: MimeEnum.images,
    }).single("attachment"),
    userService.uploadLargeAttachment
);

userRouter.post(
    "/upload/attachments",
    multerCloud({
        storage_type: StorageEnum.disk,
        file_type: MimeEnum.images,
    }).array("attachments"),
    userService.uploadAttachments
);

userRouter.post(
    "/upload/signedUrl",
    userService.uploadProfilePic_preSigned
);

userRouter.get(
    "/profile/picture_url/*path",
    userService.getUserProfilePicture_preSigned
);

userRouter.get(
    "/profile/picture/*path",
    userService.getUserProfilePicture
);

userRouter.get(
    "/users-files",
    userService.getFilesFromFolder
);

userRouter.get(
    "/files-for-user",
    userService.getUserPictures
);

userRouter.delete(
    "/delete-file/*path",
    userService.deleteFile
);

userRouter.delete(
    "/delete-files",
    userService.deleteFiles
);

userRouter.delete(
    "/delete-folder",
    userService.deleteFolder
);

export default userRouter;
