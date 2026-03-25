export interface D1Result {
  success: boolean;
  meta: {
    last_row_id: number;
    changes: number;
    rows_read: number;
    rows_written: number;
  };
}

