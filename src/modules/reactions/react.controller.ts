import { Router } from "express";
import reactService from "./react.service";
import validationMid from "../../shared/middlewares/validation";
import { createReactSchema, getReactionsSchema } from "./react.validation";
import authMiddleware from "../../shared/middlewares/authentication";

const reactRouter = Router();

reactRouter.use(authMiddleware);

reactRouter.post(
    "/createReact",
    validationMid(createReactSchema),
    reactService.createReact
);

reactRouter.get(
    "/:onModel/:refId",
    validationMid(getReactionsSchema),
    reactService.getReactions
);

export default reactRouter;
