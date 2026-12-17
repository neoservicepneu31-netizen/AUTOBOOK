import push from './api/push.js';
import transfer from './api/transfer.js';
import express from "express";

import manager from './api/manager.js';
import analysis from './api/analysis.js';
import { createServer as createViteServer } from "vite";
import path from "path";
import process from "process";

async function startServer() {
  console.log("Starting AutoBook Server v1.1...");
  if (process.env.VERCEL_ENV === 'production') throw new Error('Serveur local réservé à la recette');
  const app = express();
  app.disable('x-powered-by');
  const PORT = 3000;
  

  app.use((req,res,next)=>{
    if (!['localhost','127.0.0.1'].includes(req.hostname) ||
        (req.headers.origin && !['http://localhost:3000','http://127.0.0.1:3000'].includes(req.headers.origin))) {
      res.sendStatus(403);
      return;
    }
    next();
  });
  app.use(express.json({limit:'4mb'}));

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", version: "1.1" });
  });

  app.get("/api/test", (req, res) => {
    res.json({ message: "API is working", timestamp: new Date().toISOString() });
  });

  // Request logging middleware
  app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
  });

  app.post('/api/push',push);
  app.post('/api/manager',manager);
  app.post('/api/transfer',transfer);
  app.post('/api/analysis',analysis);

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    console.log(`Production mode: serving static files from ${distPath}`);
    
    app.use(express.static(distPath));
    
    // Fallback for SPA: serve index.html for any non-API GET request
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.includes('.')) {
        console.log(`Fallback: serving index.html for ${req.path}`);
        res.sendFile(path.join(distPath, 'index.html'));
      } else {
        next();
      }
    });
  }

  // Global error handler
  app.use((err: any, req: any, res: any, next: any) => {
    res.status(err.status === 413 ? 413 : 400).json({success:false,message:"Requête refusée."});
  });

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
