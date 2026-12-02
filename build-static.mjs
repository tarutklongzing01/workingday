import { copyFile, mkdir, rm } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

const projectRoot = process.cwd();
const outputDirectory = resolve(projectRoot, "public");
const relativeOutput = relative(projectRoot, outputDirectory);

if (!relativeOutput || relativeOutput.startsWith("..") || isAbsolute(relativeOutput)) {
    throw new Error("Refusing to rebuild an output directory outside the project");
}

const staticFiles = [
    "index.html",
    "login.html",
    "admin.html",
    "analytics.html",
    "mobile.html",
    "repairs.html",
    "personal-repairs.html",
    "box_check.html",
    "dolly.html",
    "leave.html",
    "employees-data.js",
    "salary-service.js"
];

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const file of staticFiles) {
    await copyFile(resolve(projectRoot, file), resolve(outputDirectory, file));
}

console.log(`Created public/ with ${staticFiles.length} deployable files.`);
