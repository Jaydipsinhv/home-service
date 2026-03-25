import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiClient } from '@/lib/api-client'
import { useState } from 'react'

interface ExportButtonProps {
  endpoint: string
  params?: Record<string, string | number | undefined>
  filename: string
}

export function ExportButton({ endpoint, params, filename }: ExportButtonProps) {
  const [loading, setLoading] = useState(false)

  const handleExport = async () => {
    setLoading(true)
    try {
      const blob = await apiClient.getBlob(endpoint, params)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Export failed:', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={handleExport} disabled={loading}>
      <Download className="mr-1.5 h-3.5 w-3.5" />
      {loading ? 'Exporting...' : 'Export CSV'}
    </Button>
  )
}
