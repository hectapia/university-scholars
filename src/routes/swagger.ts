import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import swaggerDocument from '../../swagger.json';

const router = Router();

router.use('/api-docs', swaggerUi.serve);
router.get('/api-docs/openapi.json', (req, res) => {
    res.json({
        ...swaggerDocument,
        schemes: [req.protocol]
    });
});
router.get('/api-docs', swaggerUi.setup(null, {
    customSiteTitle: 'University Scholars API Reference',
    explorer: true,
    swaggerUrl: '/api-docs/openapi.json'
}));

export default router;
