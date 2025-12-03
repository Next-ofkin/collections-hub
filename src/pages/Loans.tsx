import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import { Toast, useToast } from '../components/Toast'

interface Loan {
  id: string
  account_number: string
  customer_name: string
  phone_number: string
  email_address: string | null
  loan_amount: number
  outstanding_balance: number
  due_date: string
  status: 'Active' | 'Closed' | 'Settled'
  last_reminder_sent: string | null
  created_at: string
}

interface UserProfile {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

interface Template {
  id: string
  name: string
  type: 'SMS' | 'Email'
  category: string
  subject: string | null
  content: string
  is_default: boolean
}

export default function Loans() {
  const navigate = useNavigate()
  const toast = useToast()
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loans, setLoans] = useState<Loan[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [loading, setLoading] = useState(true)
  
  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Closed' | 'Settled'>('all')
  const [sortField, setSortField] = useState<'customer_name' | 'loan_amount' | 'outstanding_balance' | 'due_date'>('due_date')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')

  // Bulk selection
  const [selectedLoans, setSelectedLoans] = useState<Set<string>>(new Set())
  const [showBulkModal, setShowBulkModal] = useState(false)
  const [bulkSending, setBulkSending] = useState(false)
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0, success: 0, failed: 0 })
  const [bulkReminderType, setBulkReminderType] = useState<'sms' | 'email' | 'both'>('sms')
  const [bulkTemplate, setBulkTemplate] = useState<string>('')

  useEffect(() => {
    fetchData()
  }, [navigate])

  const fetchData = async () => {
    const { data: { session } } = await supabase.auth.getSession()

    if (!session) {
      navigate('/login')
      return
    }

    // Get user role
    const { data: userData } = await supabase
      .from('users')
      .select('id, role')
      .eq('id', session.user.id)
      .single()

    if (userData) {
      setUser(userData)
    }

    // Fetch loans
    const { data: loansData } = await supabase
      .from('loans')
      .select('*')
      .order('created_at', { ascending: false })

    if (loansData) {
      setLoans(loansData)
    }

    // Fetch SMS templates for bulk send
    const { data: templatesData } = await supabase
      .from('message_templates')
      .select('*')
      .order('category')
      .order('name')

    if (templatesData) {
      setTemplates(templatesData)
      // Set default template
      const defaultSms = templatesData.find(t => t.type === 'SMS' && t.is_default && t.category === 'first_reminder')
      if (defaultSms) {
        setBulkTemplate(defaultSms.id)
      }
    }

    setLoading(false)
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      minimumFractionDigits: 0,
    }).format(amount)
  }

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  }

  // Filter and sort loans
  const filteredLoans = loans
    .filter(loan => {
      // Status filter
      if (statusFilter !== 'all' && loan.status !== statusFilter) return false

      // Search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase()
        return (
          loan.customer_name.toLowerCase().includes(query) ||
          loan.account_number.toLowerCase().includes(query) ||
          loan.phone_number.toLowerCase().includes(query) ||
          (loan.email_address && loan.email_address.toLowerCase().includes(query))
        )
      }
      return true
    })
    .sort((a, b) => {
      let comparison = 0
      switch (sortField) {
        case 'customer_name':
          comparison = a.customer_name.localeCompare(b.customer_name)
          break
        case 'loan_amount':
          comparison = a.loan_amount - b.loan_amount
          break
        case 'outstanding_balance':
          comparison = a.outstanding_balance - b.outstanding_balance
          break
        case 'due_date':
          comparison = new Date(a.due_date).getTime() - new Date(b.due_date).getTime()
          break
      }
      return sortOrder === 'asc' ? comparison : -comparison
    })

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const getSortIcon = (field: typeof sortField) => {
    if (sortField !== field) return '↕️'
    return sortOrder === 'asc' ? '↑' : '↓'
  }

  // Bulk selection handlers
  const toggleSelectAll = () => {
    if (selectedLoans.size === filteredLoans.length) {
      setSelectedLoans(new Set())
    } else {
      setSelectedLoans(new Set(filteredLoans.map(l => l.id)))
    }
  }

  const toggleSelectLoan = (loanId: string) => {
    const newSelected = new Set(selectedLoans)
    if (newSelected.has(loanId)) {
      newSelected.delete(loanId)
    } else {
      newSelected.add(loanId)
    }
    setSelectedLoans(newSelected)
  }

  const getSelectedLoans = () => {
    return loans.filter(l => selectedLoans.has(l.id))
  }

  // Replace template variables with actual values
  const replaceVariables = (content: string, loan: Loan) => {
    return content
      .replace(/{customer_name}/g, loan.customer_name)
      .replace(/{account_number}/g, loan.account_number)
      .replace(/{loan_amount}/g, formatCurrency(loan.loan_amount))
      .replace(/{outstanding_balance}/g, formatCurrency(loan.outstanding_balance))
      .replace(/{due_date}/g, formatDate(loan.due_date))
      .replace(/{phone_number}/g, loan.phone_number)
      .replace(/{email}/g, loan.email_address || '')
  }

  // Bulk send handler
  const handleBulkSend = async () => {
    const selected = getSelectedLoans()
    if (selected.length === 0) {
      toast.error('No loans selected')
      return
    }

    const template = templates.find(t => t.id === bulkTemplate)
    if (!template) {
      toast.error('Please select a template')
      return
    }

    setBulkSending(true)
    setBulkProgress({ current: 0, total: selected.length, success: 0, failed: 0 })

    let successCount = 0
    let failedCount = 0

    for (let i = 0; i < selected.length; i++) {
      const loan = selected[i]
      
      try {
        const message = replaceVariables(template.content, loan)
        
        const { data, error } = await supabase.functions.invoke('send-notification', {
          body: {
            type: bulkReminderType,
            phone: loan.phone_number,
            email: loan.email_address,
            message: message,
            subject: template.subject || 'Loan Payment Reminder - NOLT Finance',
            htmlBody: message,
          },
        })

        if (error) throw error

        // Log notification
        await supabase.from('notifications').insert({
          loan_id: loan.id,
          type: bulkReminderType === 'both' ? 'SMS' : bulkReminderType.toUpperCase(),
          status: data?.success ? 'Sent' : 'Failed',
          message_content: message,
          sent_at: data?.success ? new Date().toISOString() : null,
          delivery_status: data?.message || 'Bulk send',
        })

        if (bulkReminderType === 'both' && loan.email_address) {
          await supabase.from('notifications').insert({
            loan_id: loan.id,
            type: 'Email',
            status: data?.success ? 'Sent' : 'Failed',
            message_content: message,
            sent_at: data?.success ? new Date().toISOString() : null,
            delivery_status: data?.message || 'Bulk send',
          })
        }

        // Update last_reminder_sent
        if (data?.success) {
          await supabase
            .from('loans')
            .update({ last_reminder_sent: new Date().toISOString() })
            .eq('id', loan.id)
          successCount++
        } else {
          failedCount++
        }

      } catch (err) {
        console.error('Error sending to', loan.customer_name, err)
        failedCount++
      }

      setBulkProgress({
        current: i + 1,
        total: selected.length,
        success: successCount,
        failed: failedCount,
      })

      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 200))
    }

    setBulkSending(false)
    setShowBulkModal(false)
    setSelectedLoans(new Set())

    // Log bulk action
    await supabase.from('logs').insert({
      event_type: 'BULK_REMINDER_SENT',
      user_id: user?.id,
      details: {
        total: selected.length,
        success: successCount,
        failed: failedCount,
        type: bulkReminderType,
        template: template.name,
      },
    })

    if (failedCount === 0) {
      toast.success(`Successfully sent ${successCount} reminders!`)
    } else if (successCount === 0) {
      toast.error(`All ${failedCount} reminders failed`)
    } else {
      toast.warning(`Sent ${successCount}, Failed ${failedCount}`)
    }

    // Refresh loans to update last_reminder_sent
    fetchData()
  }

  // Stats
  const stats = {
    total: loans.length,
    active: loans.filter(l => l.status === 'Active').length,
    settled: loans.filter(l => l.status === 'Settled').length,
    totalOutstanding: loans.reduce((sum, l) => sum + l.outstanding_balance, 0),
  }

  const canEdit = user?.role === 'Developer' || user?.role === 'Admin'

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <Toast toasts={toast.toasts} removeToast={toast.removeToast} />

      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/dashboard')}
              className="text-gray-600 hover:text-gray-800"
            >
              ← Dashboard
            </button>
            <h1 className="text-xl font-bold text-blue-600">📋 Loans</h1>
          </div>
          <div className="flex items-center gap-3">
            {canEdit && (
              <>
                <button
                  onClick={() => navigate('/loans/import')}
                  className="text-gray-600 hover:text-blue-600 font-medium transition"
                >
                  📥 Import
                </button>
                <button
                  onClick={() => navigate('/loans/new')}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
                >
                  + Add Loan
                </button>
              </>
            )}
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Total Loans</p>
            <p className="text-2xl font-bold text-gray-800">{stats.total}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Active Loans</p>
            <p className="text-2xl font-bold text-green-600">{stats.active}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Settled Loans</p>
            <p className="text-2xl font-bold text-blue-600">{stats.settled}</p>
          </div>
          <div className="bg-white rounded-lg shadow p-4">
            <p className="text-sm text-gray-500">Total Outstanding</p>
            <p className="text-2xl font-bold text-orange-600">{formatCurrency(stats.totalOutstanding)}</p>
          </div>
        </div>

        {/* Filters & Bulk Actions */}
        <div className="bg-white rounded-lg shadow p-4 mb-6">
          <div className="flex flex-wrap gap-4 items-center justify-between">
            <div className="flex flex-wrap gap-4 items-center">
              {/* Search */}
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, account, phone..."
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none w-64"
              />

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              >
                <option value="all">All Status</option>
                <option value="Active">Active</option>
                <option value="Settled">Settled</option>
                <option value="Closed">Closed</option>
              </select>
            </div>

            {/* Bulk Actions */}
            {canEdit && selectedLoans.size > 0 && (
              <div className="flex items-center gap-3">
                <span className="text-sm text-gray-600">
                  {selectedLoans.size} selected
                </span>
                <button
                  onClick={() => setShowBulkModal(true)}
                  className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition flex items-center gap-2"
                >
                  📤 Send Reminders ({selectedLoans.size})
                </button>
                <button
                  onClick={() => setSelectedLoans(new Set())}
                  className="text-gray-500 hover:text-gray-700"
                >
                  Clear
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Loans Table */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  {canEdit && (
                    <th className="px-4 py-3 text-left">
                      <input
                        type="checkbox"
                        checked={selectedLoans.size === filteredLoans.length && filteredLoans.length > 0}
                        onChange={toggleSelectAll}
                        className="w-4 h-4 text-blue-600 rounded"
                      />
                    </th>
                  )}
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Account
                  </th>
                  <th 
                    className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                    onClick={() => handleSort('customer_name')}
                  >
                    Customer {getSortIcon('customer_name')}
                  </th>
                  <th 
                    className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                    onClick={() => handleSort('loan_amount')}
                  >
                    Loan Amount {getSortIcon('loan_amount')}
                  </th>
                  <th 
                    className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                    onClick={() => handleSort('outstanding_balance')}
                  >
                    Outstanding {getSortIcon('outstanding_balance')}
                  </th>
                  <th 
                    className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider cursor-pointer hover:bg-gray-100"
                    onClick={() => handleSort('due_date')}
                  >
                    Due Date {getSortIcon('due_date')}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Last Reminder
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {filteredLoans.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 8 : 7} className="px-4 py-8 text-center text-gray-500">
                      No loans found
                    </td>
                  </tr>
                ) : (
                  filteredLoans.map((loan) => (
                    <tr 
                      key={loan.id} 
                      className="hover:bg-gray-50 cursor-pointer"
                      onClick={(e) => {
                        // Don't navigate if clicking checkbox
                        if ((e.target as HTMLElement).tagName !== 'INPUT') {
                          navigate(`/loans/${loan.id}`)
                        }
                      }}
                    >
                      {canEdit && (
                        <td className="px-4 py-4" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedLoans.has(loan.id)}
                            onChange={() => toggleSelectLoan(loan.id)}
                            className="w-4 h-4 text-blue-600 rounded"
                          />
                        </td>
                      )}
                      <td className="px-4 py-4">
                        <span className="font-mono text-sm text-gray-600">{loan.account_number}</span>
                      </td>
                      <td className="px-4 py-4">
                        <div>
                          <p className="font-medium text-gray-800">{loan.customer_name}</p>
                          <p className="text-sm text-gray-500">{loan.phone_number}</p>
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-gray-800">
                        {formatCurrency(loan.loan_amount)}
                      </td>
                      <td className="px-4 py-4 font-medium text-orange-600">
                        {formatCurrency(loan.outstanding_balance)}
                      </td>
                      <td className="px-4 py-4 text-gray-600">
                        {formatDate(loan.due_date)}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          loan.status === 'Active'
                            ? 'bg-green-100 text-green-800'
                            : loan.status === 'Settled'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-gray-100 text-gray-800'
                        }`}>
                          {loan.status}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-sm text-gray-500">
                        {loan.last_reminder_sent 
                          ? formatDate(loan.last_reminder_sent)
                          : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Results count */}
        <div className="mt-4 text-sm text-gray-600">
          Showing {filteredLoans.length} of {loans.length} loans
        </div>
      </main>

      {/* Bulk Send Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">
                  📤 Send Bulk Reminders
                </h2>
                {!bulkSending && (
                  <button
                    onClick={() => setShowBulkModal(false)}
                    className="text-gray-500 hover:text-gray-700"
                  >
                    ✕
                  </button>
                )}
              </div>

              {bulkSending ? (
                // Progress View
                <div className="space-y-4">
                  <div className="text-center">
                    <div className="text-4xl mb-2">📤</div>
                    <p className="text-gray-600">Sending reminders...</p>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full bg-gray-200 rounded-full h-4">
                    <div
                      className="bg-blue-600 h-4 rounded-full transition-all duration-300"
                      style={{ width: `${(bulkProgress.current / bulkProgress.total) * 100}%` }}
                    />
                  </div>

                  <div className="text-center text-sm text-gray-600">
                    {bulkProgress.current} of {bulkProgress.total}
                  </div>

                  <div className="flex justify-center gap-6 text-sm">
                    <span className="text-green-600">✅ Success: {bulkProgress.success}</span>
                    <span className="text-red-600">❌ Failed: {bulkProgress.failed}</span>
                  </div>
                </div>
              ) : (
                // Config View
                <div className="space-y-4">
                  <div className="bg-blue-50 rounded-lg p-4">
                    <p className="text-blue-800">
                      <strong>{selectedLoans.size}</strong> loans selected for bulk reminder
                    </p>
                  </div>

                  {/* Reminder Type */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Send Via
                    </label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setBulkReminderType('sms')}
                        className={`flex-1 py-2 px-4 rounded-lg border transition ${
                          bulkReminderType === 'sms'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                        }`}
                      >
                        📱 SMS
                      </button>
                      <button
                        onClick={() => setBulkReminderType('email')}
                        className={`flex-1 py-2 px-4 rounded-lg border transition ${
                          bulkReminderType === 'email'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                        }`}
                      >
                        ✉️ Email
                      </button>
                      <button
                        onClick={() => setBulkReminderType('both')}
                        className={`flex-1 py-2 px-4 rounded-lg border transition ${
                          bulkReminderType === 'both'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                        }`}
                      >
                        📱✉️ Both
                      </button>
                    </div>
                  </div>

                  {/* Template Selection */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Message Template
                    </label>
                    <select
                      value={bulkTemplate}
                      onChange={(e) => setBulkTemplate(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    >
                      <option value="">Select a template</option>
                      {templates
                        .filter(t => bulkReminderType === 'email' ? t.type === 'Email' : t.type === 'SMS')
                        .map(t => (
                          <option key={t.id} value={t.id}>
                            {t.name} {t.is_default ? '⭐' : ''}
                          </option>
                        ))
                      }
                    </select>
                  </div>

                  {/* Template Preview */}
                  {bulkTemplate && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Template Preview
                      </label>
                      <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-600 max-h-32 overflow-y-auto">
                        {templates.find(t => t.id === bulkTemplate)?.content}
                      </div>
                    </div>
                  )}

                  {/* Warning */}
                  <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                    <p className="text-yellow-800 text-sm">
                      ⚠️ This will send {bulkReminderType === 'both' ? 'SMS and Email' : bulkReminderType.toUpperCase()} to <strong>{selectedLoans.size}</strong> customers. This action cannot be undone.
                    </p>
                  </div>

                  <div className="flex gap-4 pt-4">
                    <button
                      onClick={() => setShowBulkModal(false)}
                      className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleBulkSend}
                      disabled={!bulkTemplate}
                      className="flex-1 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      📤 Send {selectedLoans.size} Reminders
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}