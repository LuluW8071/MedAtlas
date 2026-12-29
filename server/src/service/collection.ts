import type { RequestHandler } from 'express';
import { logger } from '../config/logger.js';
import { namespaceParamsSchema } from '../schemas/api.js';
import { bumpCorpusGeneration } from './answer_cache.js';
import { qdrant, resetEnsuredCollection } from './clients/qdrant_client.js';

export async function checkPineconeHealth(): Promise<{ status: 'ok'; service: 'pinecone' }> {
  await qdrant.getCollections();
  return { status: 'ok', service: 'pinecone' };
}

export async function listPineconeNamespaces(): Promise<{
  namespaces: Array<{ name: string; recordCount: number }>;
}> {
  const { collections } = await qdrant.getCollections();

  return {
    namespaces: await Promise.all(collections.map(async ({ name }) => ({
      name,
      recordCount: (await qdrant.count(name, { exact: true })).count,
    }))),
  };
}

export async function deletePineconeNamespace(namespace: string | string[]): Promise<void> {
  const parsedParams = namespaceParamsSchema.safeParse({ namespace });

  if (!parsedParams.success) {
    throw new Error(parsedParams.error.issues[0]?.message ?? 'Invalid namespace');
  }

  await qdrant.deleteCollection(parsedParams.data.namespace);
  resetEnsuredCollection();
  await bumpCorpusGeneration();
}

export const pineconeHealthRoute: RequestHandler = async (_request, response): Promise<void> => {
  try {
    response.json(await checkPineconeHealth());
  } catch (error) {
    logger.error({ err: error }, 'Pinecone health check failed');
    response.status(503).json({
      status: 'error',
      service: 'pinecone',
      error: 'Qdrant is unavailable',
    });
  }
};

export const listNamespacesRoute: RequestHandler = async (_request, response): Promise<void> => {
  try {
    response.json(await listPineconeNamespaces());
  } catch (error) {
    logger.error({ err: error }, 'Pinecone namespace listing failed');
    response.status(500).json({ error: 'Could not list collections' });
  }
};

export const deleteNamespaceRoute: RequestHandler = async (request, response): Promise<void> => {
  const params = namespaceParamsSchema.safeParse(request.params);
  if (!params.success) {
    response.status(400).json({ error: params.error.issues[0]?.message ?? 'Invalid namespace' });
    return;
  }
  try {
    await deletePineconeNamespace(request.params.namespace);
    response.status(204).send();
  } catch (error) {
    logger.error(
      { err: error, namespace: request.params.namespace },
      'Pinecone namespace deletion failed',
    );
    response.status(500).json({ error: 'Could not delete collection' });
  }
};
