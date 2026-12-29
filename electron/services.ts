import { backupCommands } from "./modules/backup";
import { backupRestoreCommands } from "./modules/backup-restore";
import { cliCommands } from "./modules/cli";
import { databaseCommands } from "./modules/db";
import { edgeTtsCommands } from "./modules/edge-tts";
import { llmCommands } from "./modules/llm";
import { materialCommands } from "./modules/material";
import { oauthCommands } from "./modules/oauth";
import { personaMemoryCommands } from "./modules/persona-memory";
import { profileCommands } from "./modules/profile";
import { secretsCommands } from "./modules/secrets";
import { sttCommands } from "./modules/stt";
import { sttLocalCommands } from "./modules/stt-local";
import { updateCheckCommands } from "./modules/update-check";

export const services = {
  ...cliCommands,
  ...databaseCommands,
  ...secretsCommands,
  ...llmCommands,
  ...materialCommands,
  ...edgeTtsCommands,
  ...oauthCommands,
  ...profileCommands,
  ...personaMemoryCommands,
  ...backupCommands,
  ...backupRestoreCommands,
  ...sttCommands,
  ...sttLocalCommands,
  ...updateCheckCommands,
};
