export interface Agent {
  id: number;
  organization_id: number;
  name: string;
  description: string | null;
  status: 'active' | 'inactive';
  prompt: string | null;
  created_at: string;
  updated_at: string;
}

export type CreateAgentInput = {
  name: string;
  description?: string | null;
  status?: 'active' | 'inactive';
  prompt?: string | null;
};
export type UpdateAgentInput = Partial<CreateAgentInput>;

