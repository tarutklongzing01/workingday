import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import vm from "node:vm";

const requiredFiles = ["index.html", "analytics.html", "admin.html", "mobile.html", "repairs.html", "personal-repairs.html", "dolly.html", "leave.html", "employees-data.js", "salary-service.js", "server.mjs"];
for (const file of requiredFiles) {
    if (!existsSync(file)) throw new Error(`Missing required file: ${file}`);
}

for (const file of requiredFiles.filter(name => name.endsWith(".html"))) {
    const html = await readFile(file, "utf8");
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter(match => !/\bsrc\s*=/.test(match[1]))
        .map(match => match[2]);
    scripts.forEach((source, index) => {
        const parseable = source
            .replace(/^\s*import\s+[^;]+;\s*$/gm, "")
            .replace(/^\s*export\s+/gm, "");
        try {
            new vm.Script(`(async()=>{\n${parseable}\n})`, { filename: `${file}:inline-script-${index + 1}` });
        } catch (error) {
            throw new Error(`JavaScript syntax error in ${file}: ${error.message}`);
        }
    });
}

const analytics = await readFile("analytics.html", "utf8");
if (/work_status\s*===?\s*['"]เต็มวัน['"]\s*\?\s*471/.test(analytics)) {
    throw new Error("Legacy hard-coded daily wage formula remains in analytics.html");
}
console.log("Project validation passed.");
