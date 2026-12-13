import { AppError } from "../utils/global.error.handler";

export const authorization = (roles:string[],role:string) => {
    if(!roles.includes(role)){
        throw new AppError("unAuthorized", 403);
    }
}