import { defineConfig } from "vite";
export default defineConfig({ base: "/nulle-part/", build: { target: "es2022" }, worker: { format: "es" } });
