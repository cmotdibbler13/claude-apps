// Tests that use the project folder's network spelling: a made-up server, set as boot would from settings.
import { setNetworkRoot } from "../js/paths.js";
export const NETWORK_ROOT = "\\\\server\\share\\Youtube video ideas";
setNetworkRoot(NETWORK_ROOT);
