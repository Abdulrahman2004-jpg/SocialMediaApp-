import { EventEmitter } from "node:events";
import { EventEnum } from "../../enums/event.enum";
import { redactSecrets } from "../../../config/config.service";

export const eventEmitter = new EventEmitter();

eventEmitter.on(EventEnum.confirmEmail, async (fun: () => Promise<void>) => {
    try {
        await fun();
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`[email event error] ${redactSecrets(reason)}`);
    }
});
