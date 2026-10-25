import { existsSync } from "node:fs";
import { homedir } from "node:os";

// On a Mac shared between users, /var/run/docker.sock may belong to another
// user's Docker Desktop. Prefer this user's own socket when it exists.
if (!process.env.DOCKER_HOST) {
  const userSocket = `${homedir()}/.docker/run/docker.sock`;
  if (existsSync(userSocket)) process.env.DOCKER_HOST = `unix://${userSocket}`;
}
