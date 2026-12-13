import { NextFunction, Request, Response } from "express";
import userRepository from "../../database/repositories/user.repository";
import { success_response } from "../../shared/utils/successRes";
import { S3Service } from "../../shared/services/s3.service";
import { pipeline } from "node:stream/promises";
import { AppError } from "../../shared/utils/global.error.handler";
import ChatRepository from "../../database/repositories/chat.repository";
import FriendShipRepository from "../../database/repositories/friendship.repository";
import { RoleEnum } from "../../shared/enums/user.enum";

class UserService {
    private readonly _userModel = new userRepository();
    private readonly _friendShipModel = new FriendShipRepository();
    private readonly _s3Service = new S3Service();
    private readonly _chatModel = new ChatRepository();

    // Prevent users from reading or deleting another user's S3 files/folders (admins bypass).
    private assertOwnedPath = (req: Request, targetPath: string) => {
        if (req.user?.role === RoleEnum.ADMIN) return;
        const normalized = targetPath.replace(/^\/+/, "");
        const userId = req.user!._id.toString();
        const allowedPrefixes = [
            `connect_hub/users/${userId}/`,
            `users/${userId}/`,
            `users/${userId}`,
        ];
        const isOwned = allowedPrefixes.some((prefix) =>
            normalized === prefix || normalized.startsWith(prefix)
        );
        if (!isOwned) {
            throw new AppError("You are not authorized to access this resource", 403);
        }
    };

    getProfile = async (req: Request, res: Response, next: NextFunction) => {
        const { _id } = req.user!;
        const user = await this._userModel.findById({
            id: _id,
        });

        const friendships = await this._friendShipModel.find({
            filter: {
                $or: [
                    { userA: _id },
                    { userB: _id },
                ]
            },
            options: {
                populate: [
                    { path: "userA", select: "firstName lastName email profilePic" },
                    { path: "userB", select: "firstName lastName email profilePic" },
                ]
            }
        });

        const friends = friendships.map((friendship: any) => {
            return friendship.userA._id.toString() === _id.toString()
                ? friendship.userB
                : friendship.userA;
        });

        const groups = await this._chatModel.find({
            filter: {
                participants: req.user?._id,
                groupName: { $exists: true }
            }
        })
        res.status(200).json({ message: "user profile", user, friends, groups })
    }

    uploadAttachment = async (req: Request, res: Response, next: NextFunction) => {
        if (!req.file) throw new AppError("attachment file is required", 400);
        const fileKey = await this._s3Service.uploadFile({ file: req.file, path: `users/${req.user!._id}` });
        return success_response({ res, data: fileKey })
    }

    uploadLargeAttachment = async (req: Request, res: Response, next: NextFunction) => {
        if (!req.file) throw new AppError("attachment file is required", 400);
        const fileKey = await this._s3Service.uploadLargeFile({ file: req.file, path: `users/${req.user!._id}/large` });
        return success_response({ res, data: fileKey })
    }

    uploadAttachments = async (req: Request, res: Response, next: NextFunction) => {
        const files = req.files as Express.Multer.File[] | undefined;
        if (!files?.length) throw new AppError("attachments files are required", 400);
        const fileKeys = await this._s3Service.uploadFiles({ files, path: `users/${req.user!._id}` });
        return success_response({ res, data: fileKeys })
    }

    uploadProfilePic_preSigned = async (req: Request, res: Response, next: NextFunction) => {
        const { fileName, contentType } = req.body;
        const { url, key } = await this._s3Service.createPreSignedUrl({
            fileName,
            contentType,
            path: `users/${req.user!._id}`
        });
        // await this._userModel.findByIdAndUpdate({
        //     id:req.user!._id,
        //     updateData: { profilePic: key }
        // })
        return success_response({ res, data: { url, key } })
    }

    getUserProfilePicture = async (req: Request, res: Response, next: NextFunction) => {
        const { _id } = req.user!;
        const { path } = req.params as { path: string[] };
        const { download } = req.query;
        const key = path.join("/") as string;
        this.assertOwnedPath(req, key);

        const user = await this._userModel.findById({ id: _id });
        if (!user?.profilePic) return res.status(404).json({ message: "No profile picture found" })

        const result = await this._s3Service.getFile({ key: key! });
        const stream = result.Body as NodeJS.ReadableStream;
        res.setHeader("Content-Type", result.ContentType!);
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin ");
        if (download && download === "true") {
            res.setHeader("Content-Disposition", `attachment; filename="${path.pop()}"`);
        }
        await pipeline(stream, res);
        // success_response({res,data:"Profile picture retrieved successfully"})
    }

    getUserProfilePicture_preSigned = async (req: Request, res: Response, next: NextFunction) => {
        const { path } = req.params as { path: string[] };
        const key = path.join("/") as string;
        this.assertOwnedPath(req, key);
        const { download } = req.query as { download: string };

        const url = await this._s3Service.getPreAssignedUrl({ key, download: download ? download : undefined });

        success_response({ res, data: { url } })
    }

    async getFilesFromS3(folderName: string) {
        const result = await this._s3Service.getFiles(folderName);
        const keys = result.Contents?.map((file) => {
            return { key: file.Key }
        })
        return keys;
    }

    getFilesFromFolder = async (req: Request, res: Response, next: NextFunction) => {
        const folderName = req.query.folderName as string | undefined;
        if (!folderName) throw new AppError("folder name required", 400);
        this.assertOwnedPath(req, folderName);

        const keys = await this.getFilesFromS3(folderName);
        return success_response({ res, data: keys });
    }

    getUserPictures = async (req: Request, res: Response, next: NextFunction) => {
        const folderName = `users/${req.user!._id}`;
        const userFiles = await this.getFilesFromS3(folderName);
        return success_response({ res, data: userFiles });
    }

    deleteFile = async (req: Request, res: Response, next: NextFunction) => {
        const { path } = req.params as { path: string[] };
        const key = path.join("/") as string;
        this.assertOwnedPath(req, key);
        const result = await this._s3Service.deleteFile(key);
        return success_response({ res, message: "File deleted successfully", data: result });
    }

    deleteFiles = async (req: Request, res: Response, next: NextFunction) => {
        const { keys } = req.body as { keys?: string[] };
        if (!Array.isArray(keys) || !keys.length) throw new AppError("keys array is required", 400);
        for (const key of keys) {
            this.assertOwnedPath(req, key);
        }
        const result = await this._s3Service.deleteFiles(keys)
        return success_response({ res, message: "Files deleted successfully", data: result });
    }

    deleteFolder = async (req: Request, res: Response, next: NextFunction) => {
        const { folderName } = req.query as { folderName: string };
        if (!folderName) throw new AppError("folder name required", 400);
        this.assertOwnedPath(req, folderName);
        const result = await this._s3Service.deleteFolder(folderName)
        return success_response({ res, message: "Folder deleted successfully", data: result });
    }
}


export default new UserService()