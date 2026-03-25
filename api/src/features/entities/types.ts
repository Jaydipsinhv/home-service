export interface Entity {
  id: number;
  organization_id: number;
  user_id: number;
  name: string;
  description: string | null;
  status: 'active' | 'inactive';
  type: 'web' | 'inbound' | 'outbound';
  public_key: string | null;
  secret_key: string | null;
  allowed_domains: string | null;
  button_position: string;
  button_color: string;
  button_icon: string;
  widget_title: string;
  widget_subtitle: string | null;
  trade_id: number | null;
  created_at: string;
  updated_at: string;
}

export type CreateEntityInput = Omit<Entity, 'id' | 'created_at' | 'updated_at' | 'organization_id' | 'user_id'>;
export type UpdateEntityInput = Partial<Omit<CreateEntityInput, 'type'>>;

export interface EntityWithCreator extends Entity {
  first_name?: string;
  last_name?: string;
  created_by_email?: string;
}

