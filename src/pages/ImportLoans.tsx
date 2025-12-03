import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import * as Papa from 'papaparse'
import * as XLSX from 'xlsx'

interface ParsedLoan {
  row: number
  account_number: string
  customer_name: string
  phone_number: string
  email_address: string
  loan_amount: number
  outstanding_balance: number
  due_date: string
  status: string
  errors: string[]
  isDuplicate: boolean
}

interface ImportStats {
  total: number
  valid: number
  errors: number
  duplicates: number
}

type FilterType = 'all' | 'valid' | 'errors' | 'duplicates'

export default function ImportLoans() {
  const navigate = useNavigate()
  const [userId, setUserId] = useState<string | null>(null)
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [uploadMethod, setUploadMethod] = useState<'file' | 'url'>('file')
  
  const [parsedData, setParsedData] = useState<ParsedLoan[]>([])
  const [stats, setStats] = useState<ImportStats>({ total: 0, valid: 0, errors: 0, duplicates: 0 })
  const [step, setStep] = useState<'upload' | 'preview' | 'complete'>('upload')
  const [filter, setFilter] = useState<FilterType>('all')
  const [searchTerm, setSearchTerm] = useState('')

  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session) {
        navigate('/login')
        return
      }

      setUserId(session.user.id)

      // Check permission
      const { data: userData } = await supabase
        .from('users')
        .select('role')
        .eq('id', session.user.id)
        .single()

      if (userData?.role === 'Viewer') {
        navigate('/loans')
        return
      }
    }

    checkAuth()
  }, [navigate])

  // Filter and search logic
  const filteredData = useCallback(() => {
    let filtered = parsedData

    // Apply status filter
    switch (filter) {
      case 'valid':
        filtered = filtered.filter(loan => loan.errors.length === 0 && !loan.isDuplicate)
        break
      case 'errors':
        filtered = filtered.filter(loan => loan.errors.length > 0 && !loan.isDuplicate)
        break
      case 'duplicates':
        filtered = filtered.filter(loan => loan.isDuplicate)
        break
      case 'all':
      default:
        // No filter applied
        break
    }

    // Apply search term
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim()
      filtered = filtered.filter(loan => 
        loan.account_number.toLowerCase().includes(term) ||
        loan.customer_name.toLowerCase().includes(term) ||
        loan.phone_number.toLowerCase().includes(term) ||
        loan.email_address.toLowerCase().includes(term) ||
        loan.status.toLowerCase().includes(term)
      )
    }

    return filtered
  }, [parsedData, filter, searchTerm])

  const validateRow = useCallback((row: Record<string, unknown>, rowIndex: number): ParsedLoan => {
    const errors: string[] = []
    
    // Support multiple column name formats
    const accountNumber = String(row.account_number || row['Account Number'] || row['account'] || row['Account'] || row['ACC'] || '').trim()
    const customerName = String(row.customer_name || row['Customer Name'] || row['name'] || row['Name'] || row['Customer'] || '').trim()
    const phoneNumber = fixPhoneNumber(row.phone_number || row['Phone Number'] || row['phone'] || row['Phone'] || row['Mobile'] || row['Tel'] || '')
    const emailAddress = String(row.email_address || row['Email Address'] || row['email'] || row['Email'] || '').trim()
    const loanAmountRaw = row.loan_amount || row['Loan Amount'] || row['amount'] || row['Amount'] || row['Principal'] || 0
    const outstandingRaw = row.outstanding_balance || row['Outstanding Balance'] || row['outstanding'] || row['Outstanding'] || row['balance'] || row['Balance'] || 0
    const dueDateRaw = row.due_date || row['Due Date'] || row['due'] || row['Due'] || row['Maturity'] || row['Maturity Date'] || ''
    const status = String(row.status || row['Status'] || 'Active').trim()

    // Validate required fields
    if (!accountNumber) errors.push('Account number is required')
    if (!customerName) errors.push('Customer name is required')
    if (!phoneNumber) errors.push('Phone number is required')

    // Validate amounts
    const loanAmount = parseFloat(String(loanAmountRaw).replace(/[^0-9.-]/g, ''))
    const outstandingBalance = parseFloat(String(outstandingRaw).replace(/[^0-9.-]/g, ''))

    if (isNaN(loanAmount) || loanAmount <= 0) errors.push('Invalid loan amount')
    if (isNaN(outstandingBalance) || outstandingBalance < 0) errors.push('Invalid outstanding balance')

    // Validate date
    const dueDate = parseDateValue(dueDateRaw)
    if (!dueDate) {
      errors.push('Due date is required or invalid')
    }

    // Validate status
    const validStatuses = ['Active', 'Closed', 'Settled']
    const normalizedStatus = status.charAt(0).toUpperCase() + status.slice(1).toLowerCase()
    if (!validStatuses.includes(normalizedStatus)) {
      errors.push('Status must be Active, Closed, or Settled')
    }

    return {
      row: rowIndex + 1,
      account_number: accountNumber,
      customer_name: customerName,
      phone_number: phoneNumber,
      email_address: emailAddress,
      loan_amount: isNaN(loanAmount) ? 0 : loanAmount,
      outstanding_balance: isNaN(outstandingBalance) ? 0 : outstandingBalance,
      due_date: dueDate || '',
      status: validStatuses.includes(normalizedStatus) ? normalizedStatus : 'Active',
      errors,
      isDuplicate: false,
    }
  }, [])

  // Fix phone numbers including scientific notation from Excel
  const fixPhoneNumber = (phoneInput: unknown): string => {
    if (!phoneInput) return ''
    
    let phoneStr = phoneInput.toString().trim()
    
    // Handle scientific notation (e.g., 8.01234E+10)
    if (phoneStr.includes('E') || phoneStr.includes('e')) {
      try {
        const num = Number(phoneInput)
        phoneStr = num.toFixed(0)
      } catch {
        // Keep original if conversion fails
      }
    }
    
    // Remove all non-digit characters except +
    phoneStr = phoneStr.replace(/[^\d+]/g, '')
    
    // Handle Nigerian phone numbers
    if (phoneStr.startsWith('0') && phoneStr.length === 11) {
      phoneStr = '+234' + phoneStr.substring(1)
    } else if (/^(80|81|70|90|91)/.test(phoneStr) && phoneStr.length === 10) {
      phoneStr = '+234' + phoneStr
    } else if (phoneStr.startsWith('234') && !phoneStr.startsWith('+')) {
      phoneStr = '+' + phoneStr
    }
    
    return phoneStr
  }

  // Parse date from various formats
  const parseDateValue = (dateInput: unknown): string => {
    if (!dateInput) return ''
    
    const dateStr = String(dateInput).trim()
    
    // Handle Excel serial numbers
    if (!isNaN(Number(dateStr)) && dateStr.length <= 6) {
      const serialNumber = Number(dateStr)
      if (serialNumber > 0 && serialNumber < 100000) {
        try {
          const excelEpoch = new Date(1899, 11, 30)
          const jsDate = new Date(excelEpoch.getTime() + serialNumber * 24 * 60 * 60 * 1000)
          const year = jsDate.getFullYear()
          const month = String(jsDate.getMonth() + 1).padStart(2, '0')
          const day = String(jsDate.getDate()).padStart(2, '0')
          return `${year}-${month}-${day}`
        } catch {
          return ''
        }
      }
    }

    // Handle DD/MM/YYYY or MM/DD/YYYY
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/')
      if (parts.length === 3) {
        const first = parseInt(parts[0])
        const second = parseInt(parts[1])
        const third = parseInt(parts[2])
        
        // Determine format based on values
        let year, month, day
        if (third > 1000) {
          // DD/MM/YYYY or MM/DD/YYYY
          year = third
          if (first > 12) {
            day = first
            month = second
          } else if (second > 12) {
            month = first
            day = second
          } else {
            // Assume DD/MM/YYYY for Nigerian format
            day = first
            month = second
          }
        } else if (first > 1000) {
          // YYYY/MM/DD
          year = first
          month = second
          day = third
        } else {
          return ''
        }
        
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      }
    }

    // Handle DD-MM-YYYY or YYYY-MM-DD
    if (dateStr.includes('-')) {
      const parts = dateStr.split('-')
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          // YYYY-MM-DD already correct
          return dateStr
        } else if (parts[2].length === 4) {
          // DD-MM-YYYY
          return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
        }
      }
    }

    // Try parsing as Date object
    try {
      const parsed = new Date(dateStr)
      if (!isNaN(parsed.getTime())) {
        const year = parsed.getFullYear()
        const month = String(parsed.getMonth() + 1).padStart(2, '0')
        const day = String(parsed.getDate()).padStart(2, '0')
        return `${year}-${month}-${day}`
      }
    } catch {
      return ''
    }

    return ''
  }

  const processData = useCallback(async (data: Record<string, unknown>[]) => {
    setParsing(true)
    
    // Re-fetch existing account numbers from database
    const { data: existingLoans } = await supabase
      .from('loans')
      .select('account_number')

    const dbAccounts = new Set(
      (existingLoans || []).map(l => l.account_number.toLowerCase())
    )
    
    // Filter out empty rows
    const filteredData = data.filter(row => {
      const values = Object.values(row)
      return values.some(v => v !== null && v !== undefined && String(v).trim() !== '')
    })
    
    // Track duplicates within the file
    const seenInFile = new Set<string>()
    
    const parsed = filteredData.map((row, index) => {
      const loan = validateRow(row, index)
      
      // Check for duplicate in database
      if (loan.account_number && dbAccounts.has(loan.account_number.toLowerCase())) {
        loan.isDuplicate = true
        loan.errors.push('Account number already exists in database')
      }
      
      // Check for duplicate within this file
      if (loan.account_number) {
        const accLower = loan.account_number.toLowerCase()
        if (seenInFile.has(accLower)) {
          loan.isDuplicate = true
          if (!loan.errors.includes('Duplicate account number in file')) {
            loan.errors.push('Duplicate account number in file')
          }
        } else {
          seenInFile.add(accLower)
        }
      }
      
      return loan
    })
    
    const newStats: ImportStats = {
      total: parsed.length,
      valid: parsed.filter(p => p.errors.length === 0).length,
      errors: parsed.filter(p => p.errors.length > 0 && !p.isDuplicate).length,
      duplicates: parsed.filter(p => p.isDuplicate).length,
    }

    setParsedData(parsed)
    setStats(newStats)
    setStep('preview')
    setParsing(false)
  }, [validateRow])

  const handleFileUpload = useCallback((file: File) => {
    setError('')
    setParsing(true)

    const extension = file.name.split('.').pop()?.toLowerCase()

    if (extension === 'csv') {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          if (results.data.length === 0) {
            setError('No data found in file')
            setParsing(false)
            return
          }
          processData(results.data as Record<string, unknown>[])
        },
        error: (parseError: Error) => {
          setError(`Error parsing CSV: ${parseError.message}`)
          setParsing(false)
        },
      })
    } else if (extension === 'xlsx' || extension === 'xls') {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer)
          const workbook = XLSX.read(data, { type: 'array', cellDates: true })
          const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
          const jsonData = XLSX.utils.sheet_to_json(firstSheet, { raw: false, dateNF: 'yyyy-mm-dd' })
          
          if (jsonData.length === 0) {
            setError('No data found in file')
            setParsing(false)
            return
          }
          processData(jsonData as Record<string, unknown>[])
        } catch {
          setError('Error parsing Excel file')
          setParsing(false)
        }
      }
      reader.readAsArrayBuffer(file)
    } else {
      setError('Please upload a CSV or Excel (.xlsx, .xls) file')
      setParsing(false)
    }
  }, [processData])

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0])
    }
  }

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileUpload(e.target.files[0])
    }
  }

  const handleUrlImport = async () => {
    if (!urlInput.trim()) {
      setError('Please enter a URL')
      return
    }

    setError('')
    setParsing(true)

    try {
      let fetchUrl = urlInput.trim()
      
      // Convert Google Sheets URL to CSV export URL using gviz endpoint
      if (fetchUrl.includes('docs.google.com/spreadsheets')) {
        const sheetIdMatch = fetchUrl.match(/\/d\/([a-zA-Z0-9-_]+)/)
        if (sheetIdMatch) {
          const sheetId = sheetIdMatch[1]
          const gidMatch = fetchUrl.match(/[#&]gid=([0-9]+)/)
          const gid = gidMatch ? gidMatch[1] : '0'
          
          // Use gviz endpoint which works better with public sheets
          fetchUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}`
        } else {
          setError('Invalid Google Sheets URL. Please copy the full URL from your browser.')
          setParsing(false)
          return
        }
      }
      
      // Convert Google Drive shareable link to direct download
      else if (fetchUrl.includes('drive.google.com/file')) {
        const fileIdMatch = fetchUrl.match(/\/d\/([a-zA-Z0-9-_]+)/)
        if (fileIdMatch) {
          const fileId = fileIdMatch[1]
          fetchUrl = `https://drive.google.com/uc?export=download&id=${fileId}`
        } else {
          setError('Invalid Google Drive URL.')
          setParsing(false)
          return
        }
      }

      const response = await fetch(fetchUrl, {
        method: 'GET',
        mode: 'cors',
        headers: {
          'Accept': 'text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        credentials: 'omit'
      })
      
      if (!response.ok) {
        throw new Error(`Failed to fetch: ${response.status}`)
      }

      const blob = await response.blob()
      
      // Check if we got HTML instead of data (common error)
      if (blob.type.includes('html') || blob.size < 100) {
        setError('Could not access the file. Make sure the Google Sheet is shared publicly ("Anyone with the link can view").')
        setParsing(false)
        return
      }

      // Determine file type and parse
      const contentType = blob.type
      
      if (contentType.includes('csv') || contentType.includes('text') || fetchUrl.includes('tqx=out:csv')) {
        const text = await blob.text()
        Papa.parse(text, {
          header: true,
          skipEmptyLines: true,
          complete: (results) => {
            if (results.data.length === 0) {
              setError('No data found in file')
              setParsing(false)
              return
            }
            processData(results.data as Record<string, unknown>[])
          },
          error: (parseError: Error) => {
            setError(`Error parsing CSV: ${parseError.message}`)
            setParsing(false)
          },
        })
      } else if (contentType.includes('spreadsheet') || contentType.includes('excel') || fetchUrl.endsWith('.xlsx') || fetchUrl.endsWith('.xls')) {
        const arrayBuffer = await blob.arrayBuffer()
        const data = new Uint8Array(arrayBuffer)
        const workbook = XLSX.read(data, { type: 'array', cellDates: true })
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
        const jsonData = XLSX.utils.sheet_to_json(firstSheet, { raw: false, dateNF: 'yyyy-mm-dd' })
        
        if (jsonData.length === 0) {
          setError('No data found in file')
          setParsing(false)
          return
        }
        processData(jsonData as Record<string, unknown>[])
      } else {
        // Try parsing as CSV anyway
        const text = await blob.text()
        Papa.parse(text, {
          header: true,
          skipEmptyLines: true,
          complete: (results) => {
            if (results.data.length === 0) {
              setError('No data found. Make sure the URL points to a valid file.')
              setParsing(false)
              return
            }
            processData(results.data as Record<string, unknown>[])
          },
          error: () => {
            setError('Could not parse the file.')
            setParsing(false)
          },
        })
      }
    } catch {
      setError('Failed to fetch file. Make sure the URL is publicly accessible. For Google Sheets, set sharing to "Anyone with the link can view".')
      setParsing(false)
    }
  }

  const handleImport = async () => {
    setImporting(true)
    setError('')

    try {
      // Re-fetch existing account numbers right before import
      const { data: existingLoans } = await supabase
        .from('loans')
        .select('account_number')

      const existingSet = new Set(
        (existingLoans || []).map(l => l.account_number.toLowerCase())
      )

      // Filter valid loans that are NOT duplicates (check both DB and within file)
      const seenInFile = new Set<string>()
      const validLoans: ParsedLoan[] = []

      for (const loan of parsedData) {
        if (loan.errors.length > 0) continue // Skip invalid
        
        const accLower = loan.account_number.toLowerCase()
        
        // Check if exists in database
        if (existingSet.has(accLower)) continue
        
        // Check if duplicate within the file
        if (seenInFile.has(accLower)) continue
        
        seenInFile.add(accLower)
        validLoans.push(loan)
      }

      if (validLoans.length === 0) {
        setError('No valid loans to import. All loans either have errors or already exist in the database.')
        setImporting(false)
        return
      }

      const loansToInsert = validLoans.map(loan => ({
        account_number: loan.account_number,
        customer_name: loan.customer_name,
        phone_number: loan.phone_number,
        email_address: loan.email_address || null,
        loan_amount: loan.loan_amount,
        outstanding_balance: loan.outstanding_balance,
        due_date: loan.due_date,
        status: loan.status,
        created_by: userId,
      }))

      const { error: insertError } = await supabase
        .from('loans')
        .insert(loansToInsert)

      if (insertError) {
        setError(insertError.message)
        setImporting(false)
        return
      }

      // Log the import
      await supabase.from('logs').insert({
        event_type: 'BULK_IMPORT',
        user_id: userId,
        details: {
          total_imported: validLoans.length,
          total_skipped: parsedData.length - validLoans.length,
        },
      })

      setSuccess(`Successfully imported ${validLoans.length} loans!`)
      setStats(prev => ({ ...prev, valid: validLoans.length }))
      setStep('complete')
    } catch {
      setError('An error occurred during import')
    }

    setImporting(false)
  }

  const downloadErrorReport = () => {
    const errorRows = parsedData.filter(p => p.errors.length > 0)
    const csvContent = [
      ['Row', 'Account Number', 'Customer Name', 'Errors'].join(','),
      ...errorRows.map(row => 
        [row.row, row.account_number, row.customer_name, `"${row.errors.join('; ')}"`].join(',')
      )
    ].join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'import_errors.csv'
    a.click()
  }

  const downloadTemplate = () => {
    const template = [
      ['account_number', 'customer_name', 'phone_number', 'email_address', 'loan_amount', 'outstanding_balance', 'due_date', 'status'].join(','),
      ['ACC-001', 'John Doe', '08012345678', 'john@example.com', '500000', '450000', '2025-03-01', 'Active'].join(','),
      ['ACC-002', 'Jane Smith', '08087654321', 'jane@example.com', '750000', '750000', '2025-04-15', 'Active'].join(','),
    ].join('\n')

    const blob = new Blob([template], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'loan_import_template.csv'
    a.click()
  }

  const clearFilters = () => {
    setFilter('all')
    setSearchTerm('')
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-4">
          <button 
            onClick={() => navigate('/loans')} 
            className="text-gray-600 hover:text-gray-800"
          >
            ← Back
          </button>
          <h1 className="text-xl font-bold text-blue-600">Import Loans</h1>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto px-4 py-8">
        {error && (
          <div className="bg-red-50 text-red-600 px-4 py-3 rounded-lg mb-6">
            {error}
          </div>
        )}

        {success && (
          <div className="bg-green-50 text-green-600 px-4 py-3 rounded-lg mb-6">
            {success}
          </div>
        )}

        {step === 'upload' && (
          <div className="space-y-6">
            {/* Upload Method Toggle */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Upload Method</h2>
              <div className="flex gap-2">
                <button
                  onClick={() => setUploadMethod('file')}
                  className={`px-4 py-2 rounded-lg font-medium transition ${
                    uploadMethod === 'file' 
                      ? 'bg-blue-600 text-white' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  📁 File Upload
                </button>
                <button
                  onClick={() => setUploadMethod('url')}
                  className={`px-4 py-2 rounded-lg font-medium transition ${
                    uploadMethod === 'url' 
                      ? 'bg-blue-600 text-white' 
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  🔗 URL / Google Sheets
                </button>
              </div>
            </div>

            {uploadMethod === 'file' ? (
              /* File Upload */
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 mb-4">Upload File</h2>
                
                <div
                  className={`border-2 border-dashed rounded-lg p-8 text-center transition ${
                    dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
                  }`}
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                >
                  <div className="text-4xl mb-4">📁</div>
                  <p className="text-gray-600 mb-2">
                    Drag and drop your file here
                  </p>
                  <p className="text-gray-400 text-sm mb-4">or</p>
                  <label className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition cursor-pointer">
                    Browse Files
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleFileInput}
                      className="hidden"
                    />
                  </label>
                  <p className="text-gray-400 text-sm mt-4">
                    Supports: CSV, Excel (.xlsx, .xls)
                  </p>
                </div>
              </div>
            ) : (
              /* URL Import */
              <div className="bg-white rounded-lg shadow p-6">
                <h2 className="text-lg font-semibold text-gray-800 mb-4">Import from URL</h2>
                <div className="flex gap-4">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Paste Google Sheets URL or direct file link"
                    className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                  <button
                    onClick={handleUrlImport}
                    disabled={parsing}
                    className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50"
                  >
                    {parsing ? 'Loading...' : 'Import'}
                  </button>
                </div>
                
                <div className="mt-4 p-4 bg-blue-50 rounded-lg">
                  <h4 className="font-medium text-blue-800 mb-2">✅ Supported URLs:</h4>
                  <ul className="text-sm text-blue-700 space-y-1 list-disc list-inside">
                    <li>Google Sheets (must be shared: "Anyone with the link can view")</li>
                    <li>Google Drive files (CSV/Excel with public access)</li>
                    <li>Direct links to CSV or Excel files</li>
                  </ul>
                </div>

                <div className="mt-4 p-4 bg-yellow-50 rounded-lg">
                  <h4 className="font-medium text-yellow-800 mb-2">⚠️ For Google Sheets:</h4>
                  <ol className="text-sm text-yellow-700 space-y-1 list-decimal list-inside">
                    <li>Open your Google Sheet</li>
                    <li>Click <strong>Share</strong> button (top right)</li>
                    <li>Click <strong>"Anyone with the link"</strong></li>
                    <li>Set to <strong>Viewer</strong></li>
                    <li>Click <strong>Done</strong></li>
                    <li>Copy the URL and paste it above</li>
                  </ol>
                </div>
              </div>
            )}

            {/* Template Download */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Need a Template?</h2>
              <p className="text-gray-600 mb-4">
                Download our template to ensure your data is formatted correctly.
              </p>
              <button
                onClick={downloadTemplate}
                className="bg-gray-100 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-200 transition"
              >
                📥 Download Template
              </button>
            </div>

            {/* Column Mapping Info */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
              <h3 className="font-medium text-blue-800 mb-2">Expected Columns</h3>
              <p className="text-blue-600 text-sm mb-3">We recognize multiple column name formats:</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-blue-700">
                <span>• account_number / Account Number *</span>
                <span>• customer_name / Customer Name / Name *</span>
                <span>• phone_number / Phone Number / Phone / Mobile *</span>
                <span>• email_address / Email Address / Email</span>
                <span>• loan_amount / Loan Amount / Amount *</span>
                <span>• outstanding_balance / Outstanding Balance *</span>
                <span>• due_date / Due Date / Maturity Date *</span>
                <span>• status / Status (Active/Closed/Settled)</span>
              </div>
              <p className="text-blue-600 text-sm mt-3">* Required fields</p>
            </div>

            {/* Loading indicator */}
            {parsing && (
              <div className="bg-white rounded-lg shadow p-6 text-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                <p className="text-gray-600">Processing file...</p>
              </div>
            )}
          </div>
        )}

        {step === 'preview' && (
          <div className="space-y-6">
            {/* Stats */}
            <div className="grid grid-cols-4 gap-4">
              <div className="bg-white rounded-lg shadow p-4 text-center">
                <p className="text-2xl font-bold text-gray-800">{stats.total}</p>
                <p className="text-gray-500 text-sm">Total Rows</p>
              </div>
              <div className="bg-white rounded-lg shadow p-4 text-center">
                <p className="text-2xl font-bold text-green-600">{stats.valid}</p>
                <p className="text-gray-500 text-sm">Valid</p>
              </div>
              <div className="bg-white rounded-lg shadow p-4 text-center">
                <p className="text-2xl font-bold text-red-600">{stats.errors}</p>
                <p className="text-gray-500 text-sm">Errors</p>
              </div>
              <div className="bg-white rounded-lg shadow p-4 text-center">
                <p className="text-2xl font-bold text-yellow-600">{stats.duplicates}</p>
                <p className="text-gray-500 text-sm">Duplicates</p>
              </div>
            </div>

            {/* Filter Controls */}
            <div className="bg-white rounded-lg shadow p-6">
              <div className="flex flex-col md:flex-row gap-4 md:items-center justify-between">
                <div className="flex flex-col md:flex-row gap-4 md:items-center">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Filter by Status
                    </label>
                    <select
                      value={filter}
                      onChange={(e) => setFilter(e.target.value as FilterType)}
                      className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      <option value="all">All Records ({parsedData.length})</option>
                      <option value="valid">Valid Only ({stats.valid})</option>
                      <option value="errors">Errors Only ({stats.errors})</option>
                      <option value="duplicates">Duplicates Only ({stats.duplicates})</option>
                    </select>
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Search
                    </label>
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search account, name, phone, email..."
                      className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none w-full md:w-64"
                    />
                  </div>
                </div>

                {(filter !== 'all' || searchTerm) && (
                  <button
                    onClick={clearFilters}
                    className="px-3 py-2 text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg hover:bg-gray-50 transition self-start md:self-auto"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {/* Results Count */}
              <div className="mt-4 text-sm text-gray-600">
                Showing {filteredData().length} of {parsedData.length} records
                {(filter !== 'all' || searchTerm) && (
                  <span className="ml-2">
                    (filtered from {parsedData.length} total)
                  </span>
                )}
              </div>
            </div>

            {/* Preview Table */}
            <div className="bg-white rounded-lg shadow overflow-hidden">
              <div className="p-4 border-b flex justify-between items-center">
                <h2 className="text-lg font-semibold text-gray-800">Preview</h2>
                {stats.errors > 0 && (
                  <button
                    onClick={downloadErrorReport}
                    className="text-red-600 hover:text-red-800 text-sm"
                  >
                    📥 Download Error Report
                  </button>
                )}
              </div>
              <div className="overflow-x-auto max-h-96">
                <table className="w-full">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Row</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Account</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Customer</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Phone</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Amount</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Due Date</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Status</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Issues</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {filteredData().map((loan) => (
                      <tr 
                        key={loan.row} 
                        className={
                          loan.errors.length > 0 && !loan.isDuplicate ? 'bg-red-50' : 
                          loan.isDuplicate ? 'bg-yellow-50' : 
                          'hover:bg-gray-50'
                        }
                      >
                        <td className="px-4 py-2 text-sm text-gray-600">{loan.row}</td>
                        <td className="px-4 py-2 text-sm text-gray-800">{loan.account_number}</td>
                        <td className="px-4 py-2 text-sm text-gray-800">{loan.customer_name}</td>
                        <td className="px-4 py-2 text-sm text-gray-600">{loan.phone_number}</td>
                        <td className="px-4 py-2 text-sm text-gray-800">
                          {loan.loan_amount.toLocaleString()}
                        </td>
                        <td className="px-4 py-2 text-sm text-gray-600">{loan.due_date}</td>
                        <td className="px-4 py-2">
                          <span className={`px-2 py-1 rounded-full text-xs ${
                            loan.status === 'Active' ? 'bg-green-100 text-green-800' :
                            loan.status === 'Settled' ? 'bg-blue-100 text-blue-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {loan.status}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          {loan.errors.length > 0 ? (
                            <span className="text-red-600 text-xs">{loan.errors.join(', ')}</span>
                          ) : loan.isDuplicate ? (
                            <span className="text-yellow-600 text-xs">⚠ Duplicate</span>
                          ) : (
                            <span className="text-green-600 text-xs">✓ Valid</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-4">
              <button
                onClick={() => {
                  setStep('upload')
                  setParsedData([])
                  setStats({ total: 0, valid: 0, errors: 0, duplicates: 0 })
                  setFilter('all')
                  setSearchTerm('')
                }}
                className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
              >
                ← Back to Upload
              </button>
              <button
                onClick={handleImport}
                disabled={importing || stats.valid === 0}
                className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {importing ? 'Importing...' : `Import ${stats.valid} Valid Loans`}
              </button>
            </div>
          </div>
        )}

        {step === 'complete' && (
          <div className="bg-white rounded-lg shadow p-8 text-center">
            <div className="text-6xl mb-4">🎉</div>
            <h2 className="text-2xl font-bold text-gray-800 mb-2">Import Complete!</h2>
            <p className="text-gray-600 mb-6">
              Successfully imported {stats.valid} loans into the system.
            </p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={() => {
                  setStep('upload')
                  setParsedData([])
                  setStats({ total: 0, valid: 0, errors: 0, duplicates: 0 })
                  setFilter('all')
                  setSearchTerm('')
                  setSuccess('')
                }}
                className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
              >
                Import More
              </button>
              <button
                onClick={() => navigate('/loans')}
                className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
              >
                View Loans
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}