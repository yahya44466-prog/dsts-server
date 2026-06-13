# DSTS Server (Backend)

Dynamic Subject Tracking System (DSTS) Backend API built with Node.js, Express, and Prisma ORM (MySQL).

## Prerequisites

- Node.js (v16+)
- MySQL (via XAMPP or standalone server running on port 3306)

## Setup and Installation

1. Copy `.env.example` to `.env` and configure your database link and JWT secrets:
   ```bash
   cp .env.example .env
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Setup your database. Create a database called `dsts_db` in MySQL, then run:
   ```bash
   npx prisma migrate dev --name init
   ```

4. Start development server:
   ```bash
   npm run dev
   ```

## Folder Structure

```
dsts-server/
├── prisma/
│   └── schema.prisma
├── src/
│   ├── config/       # Configuration files (Prisma, database configs)
│   ├── middleware/   # Custom Express middlewares (auth, validation check)
│   ├── modules/      # Business logic modules (controllers, services)
│   ├── routes/       # API Routes index and routing setup
│   ├── services/     # Third-party integrations or auxiliary services
│   ├── validators/   # Request body validator schemas
│   ├── utils/        # Utility helpers and functions
│   └── app.js        # Express application setup
├── .env.example
├── .env
├── package.json
└── server.js
```
