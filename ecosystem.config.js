/**
 * AE WEDDINGS — Configuration PM2 (déploiement VPS, sans Vercel)
 *
 * Prérequis sur le VPS :
 *   1. bun install --frozen-lockfile
 *   2. bunx prisma generate (et db push / migrate selon la base)
 *   3. bun run build        (sortie standalone + copie static/public)
 *   4. pm2 start ecosystem.config.js
 *   5. pm2 save && pm2 startup  (redémarrage automatique au boot)
 */
module.exports = {
  apps: [
    {
      name: "ae-weddings",
      // Serveur Next.js standalone (Node.js classique — aucun runtime Edge).
      script: ".next/standalone/server.js",
      cwd: __dirname,
      instances: 1, // SQLite/Next : un seul processus (scaled via Nginx si besoin)
      exec_mode: "fork",
      autorestart: true,
      max_memory_restart: "600M",
      watch: false,
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        HOSTNAME: "0.0.0.0",
        // Complétez ici ou via `pm2 start ecosystem.config.js --update-env`
        // DATABASE_URL: "file:/var/www/ae-weddings/db/prod.db",
        // NEXT_PUBLIC_APP_URL: "https://votre-domaine.fr",
        // RESEND_API_KEY: "re_...",
        // RESEND_FROM: "AE Weddings <invitations@votre-domaine.fr>",
      },
      out_file: "./logs/out.log",
      error_file: "./logs/err.log",
      merge_logs: true,
      time: true,
    },
  ],
};
