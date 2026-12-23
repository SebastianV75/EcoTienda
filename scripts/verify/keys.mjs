// Prints a throwaway JWT secret and the anon and service_role keys signed with it.
import { createHmac, randomBytes } from "node:crypto";

const secret = randomBytes(32).toString("hex");
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const key = (role) => {
	const now = Math.floor(Date.now() / 1000);
	const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ role, iss: "local", iat: now, exp: now + 7 * 86400 })}`;
	return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
};

console.log(`JWT_SECRET=${secret}\nANON_KEY=${key("anon")}\nSERVICE_KEY=${key("service_role")}`);
