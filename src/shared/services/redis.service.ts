import { createClient, RedisClientType } from "@redis/client";
import { REDIS_URL, redactSecrets } from "../../config/config.service";
import { Types } from "mongoose";
import { EventEnum } from "../enums/event.enum";

class RedisService{
    private readonly client : RedisClientType
    // false while the app is starting, true once the first connection succeeded
    private isReady = false
    constructor(){
        this.client = createClient({
            url: REDIS_URL!,
            socket: {
                reconnectStrategy: (retries) => {
                    // While starting: try 3 times, then stop with a clear error (the default is to retry forever).
                    if (!this.isReady) {
                        return retries >= 3
                            ? new Error("could not connect to Redis (check REDIS_URL and that Redis is running)")
                            : 500;
                    }
                    // After a successful start: keep reconnecting, slowly increasing the delay.
                    return Math.min(retries * 100, 3000);
                }
            }
        });
        this.handelEvent();
    }

    handelEvent(){
        this.client.on("error",(error: NodeJS.ErrnoException)=>{
            // Log only a short, redacted reason (not the whole error object).
            const reason = error.code || error.message || error.name;
            console.error(`Redis error: ${redactSecrets(String(reason))}`);
        })
    }

    async connect(){
        await this.client.connect();
        this.isReady = true;
        console.log("Redis Connected Successfully");
        
    }

    revokedToken_key = ({ userId, jti } : {userId:Types.ObjectId, jti:string}) => {
        return `revokedToken::${userId}::${jti}`;
    };
    
    getUser_revokedKeys = ({ userId } : {userId:Types.ObjectId}) => {
        return `revokedToken::${userId}`;
    };
    
    profile_key = ({ userId } : {userId:Types.ObjectId}) => {
        return `profile::${userId}`;
    };
    
    otp_key = ({ email, subject = EventEnum.confirmEmail } : {email:string, subject?:string}) => {
        return `otp::${email}::${subject}`;
    };
    
    max_tries_otp = ({ email }: {email:string}) => {
        return `${this.otp_key({email})}::max_tries`;
    };
    
    blocked_otp = ({ email }: {email:string}) => {
        return `${this.otp_key({email})}::blocked`;
    };

    confirm_tries_otp = ({ email }: {email:string}) => {
        return `${this.otp_key({email})}::confirm_tries`;
    };
    
    set = async({key,value,ttl}:{key:string,value:string|object|number,ttl:number})=>{
        try {
            const data = typeof value == "string" ? value : JSON.stringify(value);
            return ttl ? await this.client.set(key,data,{EX:ttl}) : await this.client.set(key,data)
        } catch (error) {
            console.log({error,mes:"error on set cash operation"});
            
        }
    }
    update = async({key,value,ttl}:{key:string,value:string,ttl:number})=>{
        try {
            if(await this.client.exists(key)) return 0;
            return await this.set({key,value,ttl});
        } catch (error) {
            console.log({error,mes:"error on update cash operation"});
            
        }
    }
    get = async(key:string)=>{
        try {
            const value = await this.client.get(key);
            if (value === null) return null;
            try {
                return JSON.parse(value)  // if the type of data is an object
            } catch (error) {
                return value // if the last line return error so the data was string
            }
        } catch (error) {
            console.log({error,mes:"error on get cash operation"});
            
        }
    }
    ttl = async(key:string)=>{
        try {
            return await this.client.ttl(key)
        } catch (error) {
            console.log({error,mes:"error on ttl cash operation"});
            
        }
    }
    exists = async(key:string)=>{
        try {
            return await this.client.exists(key)
        } catch (error) {
            console.log({error,mes:"error on exsits cash operation"});
            
        }
    }
    expire = async({key,ttl}:{key:string,ttl:number})=>{
        try {
            return await this.client.expire(key, ttl)
        } catch (error) {
            console.log({error,mes:"error on expire cash operation"});
            
        }
    }
    del = async(key:string)=>{
        try {
            return await this.client.del(key)
        } catch (error) {
            console.log({error,mes:"error on del cash operation"});
            
        }
    }
    
    keys = async(pattern:string)=>{
        try {
            return await this.client.keys(`${pattern}*`)
        } catch (error) {
            console.log({error,mes:"error on keys cash operation"});
            
        }
    }
    
    
    incr = async(key:string)=>{
        try {
            return await this.client.incr(key)
        } catch (error) {
            console.log({error,mes:"error on increament cash operation"});
            
        }
    }

    // -------------FCM Caching----------------

    key (userId:Types.ObjectId){
        return `user:FCM:${userId}`
    }
    async addFCM (userId:Types.ObjectId,FCMToken:string){
        return await this.client.sAdd(this.key(userId),FCMToken)
    }
    async removeFCM (userId:Types.ObjectId,FCMToken:string){
        return await this.client.sRem(this.key(userId),FCMToken)
    }
    async getFCMs (userId:Types.ObjectId){
        return await this.client.sMembers(this.key(userId))
    }
    async hasFCMs (userId:Types.ObjectId){
        return await this.client.sCard(this.key(userId))
    }
    async removeFCMUser (userId:Types.ObjectId){
        return await this.client.del(this.key(userId))
    }


    // -------------socketIo Caching----------------

    socketIoKey (userId:Types.ObjectId){
        return `user:socketIo:${userId}`
    }
    async addSocketIo (userId:Types.ObjectId,SocketIoId:string){
        return await this.client.sAdd(this.socketIoKey(userId),SocketIoId)
    }
    async removeSocketIo (userId:Types.ObjectId,SocketIoId:string){
        return await this.client.sRem(this.socketIoKey(userId),SocketIoId)
    }
    async getSocketIos (userId:Types.ObjectId){
        return await this.client.sMembers(this.socketIoKey(userId))
    }
    async hasSocketIos (userId:Types.ObjectId){
        return await this.client.sCard(this.socketIoKey(userId))
    }
    async removeSocketIoUser (userId:Types.ObjectId){
        return await this.client.del(this.socketIoKey(userId))
    }
}

export default new RedisService()