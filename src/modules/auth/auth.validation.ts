import * as z from "zod";
import { GenderEnum, RoleEnum } from "../../shared/enums/user.enum";
import { general_rules } from "../../shared/validation/generalRules.validation";

export const signUpSchema = {
    body:z.object({
        userName: general_rules.userName,
        email: general_rules.email,
        phone: general_rules.phone,
        address: general_rules.address,
        age: general_rules.age,
        gender: general_rules.gender,
        role: general_rules.role,
        password: general_rules.password,
        cPassword: general_rules.cPassword
        }).refine((data)=>{
            return data.password == data.cPassword
        },
        {
            error:"cPassword must match password",
            path:["cPassword"]
        })
}

export const signUpSchema_graphQl = z.strictObject({
        userName: general_rules.userName,
        email: general_rules.email,
        phone: general_rules.phone,
        address: general_rules.address,
        age: general_rules.age,
        gender: general_rules.gender,
        role: general_rules.role,
        password: general_rules.password,
        cPassword: general_rules.cPassword
        }).refine((data)=>{
            return data.password == data.cPassword
        },
        {
            error:"cPassword must match password",
            path:["cPassword"]
        })

export const updateUserSchema_graphQl = z.strictObject({
        firstName: general_rules.firstName.optional(),
        lastName: general_rules.lastName.optional(),
        email: general_rules.email.optional(),
        phone: general_rules.phone.optional(),
        address: general_rules.address.optional(),
        age: general_rules.age.optional(),
        gender: general_rules.gender.optional()
        })



export const signInSchema = {
    body:z.object({
        email: general_rules.email,
        password: z.string().min(1, { message: "password is required" }),
        fcm: z.string().optional(),
        })
}

export const refreshTokenSchema = {
    body: z.object({
        refreshToken: z.string().min(1, { message: "refreshToken is required" }),
    })
}

export const logoutSchema = {
    body: z.object({
        refreshToken: z.string().min(1).optional(),
    }).optional()
}


export const confirmEmail_schema = {
    body:z.object({
        email:general_rules.email,
        code:z.string().regex(/^\d{6}$/)
    }).required()
}

export const resendEmail_schema = {
    body:z.object({
        email:general_rules.email,
    }).required()
}


