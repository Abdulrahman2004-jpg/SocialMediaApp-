import http from "node:http";

import { ConfigError, NODE_ENV, PORT, redactSecrets, validateConfig } from "./config/config.service";

const startServer = async () => {
    // 1) Validate the configuration first. It throws a clear ConfigError if something required is missing.
    const warnings = validateConfig();
    warnings.forEach((warning) => console.warn(`[config] warning: ${warning}`));

    // 2) Load the rest of the app only now: several modules read the configuration the moment they are imported.
    const { app } = await import("./app");
    const { checkConnectionDB } = await import("./database/db.connection");
    const { default: redisService } = await import("./shared/services/redis.service");
    const { default: socketGateway } = await import("./modules/socket/socket.gateway");
    const { default: storyCleanupService } = await import("./modules/stories/story.cleanup");

    const server = http.createServer(app);

    await checkConnectionDB();
    await redisService.connect();
    socketGateway.initIo(server);

    await new Promise<void>((resolve, reject) => {
        server.once("error", reject); // for example: port already in use
        server.listen(PORT, () => {
            server.off("error", reject);
            resolve();
        });
    });

    storyCleanupService.start();
    console.log(`ConnectHub server listening on port ${PORT} (${NODE_ENV})`);
};

startServer().catch((error: unknown) => {
    if (error instanceof ConfigError) {
        console.error(error.message);
    } else {
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`Failed to start ConnectHub: ${redactSecrets(reason)}`);
    }
    process.exit(1);
});
