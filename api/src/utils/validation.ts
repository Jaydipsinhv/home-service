import { AppContext } from '../types/context';

export function validateId(c: AppContext, paramName: string = 'id'): number {
  const id = parseInt(c.req.param(paramName));
  if (isNaN(id) || id < 1) {
    throw new Error(`Invalid ${paramName} format`);
  }
  return id;
}

