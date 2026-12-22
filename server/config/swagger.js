// server/config/swagger.js
import path from 'node:path';
import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import env from './env.js';

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'PRAKTIS API Documentation',
      version: '2.0.0',
      description:
        'Dokumentasi interaktif OpenAPI 3.0 untuk API PRAKTIS, mencakup Rich Text Task Instructions dan Multi-Format Task Submission.',
    },
    servers: [
      { url: `http://localhost:${env.port}`, description: 'Local Development Server' },
      { url: 'https://api.praktis-project.site', description: 'Production API Server' },
    ],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'auth_token' },
      },
    },
    security: [{ bearerAuth: [] }, { cookieAuth: [] }],
  },
  apis: [path.join(import.meta.dirname, '../routes/*.js').replace(/\\/g, '/')],
};

export const openApiSpec = swaggerJsdoc(options);
export const swaggerUiOptions = {
  explorer: true,
  customSiteTitle: 'PRAKTIS API Docs',
};

// Swagger UI aktif di development; di production hanya jika ENABLE_API_DOCS=true
export const isApiDocsEnabled = () =>
  env.nodeEnv !== 'production' || process.env.ENABLE_API_DOCS === 'true';

export default swaggerUi;
