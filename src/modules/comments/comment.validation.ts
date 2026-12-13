import * as z from "zod";
import { general_rules } from "../../shared/validation/generalRules.validation";
import { OnModelEnum } from "../../shared/enums/comment.enum";

export const createCommentSchema = {
    body: z.object({
        content: z.string().trim().optional(),
        attachments: z.array(z.any()).optional(),
        tags: z.array(general_rules.id).optional(),
        onModel: z.enum(OnModelEnum),
    }).superRefine((args, ctx) => {
        if (!args.content && !args.attachments?.length) {
            ctx.addIssue({
                code: "custom",
                path: ["content"],
                message: "content or attachments is required"
            })
        }

        if (args.tags?.length) {
            const uniqueTags = new Set(args.tags)
            if (args.tags.length !== uniqueTags.size) {
                ctx.addIssue({
                    code: "custom",
                    path: ["tags"],
                    message: "Duplicate tag"
                })
            }
        }
    }),
    params: z.object({
        postId: general_rules.id,
        commentId: general_rules.id.optional()
    })
}

export const getCommentsSchema = {
    params: z.object({
        postId: general_rules.id,
    })
}

export const updateCommentSchema = {
    params: z.object({
        postId: general_rules.id,
        commentId: general_rules.id,
    }),
    body: z.object({
        content: z.string().trim().min(1, { message: "content is required" }),
    })
}

export const deleteCommentSchema = {
    params: z.object({
        postId: general_rules.id,
        commentId: general_rules.id,
    })
}
