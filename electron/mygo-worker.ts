import { installIpcBridge, registerCommands } from "./ipc";
import { stopCli } from "./modules/cli";
import { closeDatabase } from "./modules/db";
import { syncCommands } from "./modules/folder-sync";
import { installCommands } from "./modules/update-check";
import { services } from "./services";

console.log = console.info = console.error;
process.once("exit", () => {
  stopCli();
  closeDatabase();
});

registerCommands({ ...services, ...installCommands, ...syncCommands });
installIpcBridge();
