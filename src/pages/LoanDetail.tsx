import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate, useParams } from 'react-router-dom'
import { sendSMS, sendEmail, sendBoth, messageTemplates, emailTemplates } from '../services/smarthive'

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
  updated_at: string
}

interface Activity {
  id: string
  action_type: string
  description: string
  created_at: string
  performed_by: string | null
}

interface UserProfile {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

export default function LoanDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [loan, setLoan] = useState<Loan | null>(null)
  const [activities, setActivities] = useState<Activity[]>([])
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [showEditModal, setShowEditModal] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [sendingReminder, setSendingReminder] = useState(false)
  const [showReminderModal, setShowReminderModal] = useState(false)
  const [reminderType, setReminderType] = useState<'sms' | 'email' | 'both'>('sms')
  const [reminderTemplate, setReminderTemplate] = useState<'first' | 'second' | 'final'>('first')

  // Edit form state
  const [editForm, setEditForm] = useState({
    customer_name: '',
    phone_number: '',
    email_address: '',
    loan_amount: '',
    outstanding_balance: '',
    due_date: '',
    status: 'Active' as 'Active' | 'Closed' | 'Settled',
  })

  useEffect(() => {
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

      // Fetch loan details
      const { data: loanData, error: loanError } = await supabase
        .from('loans')
        .select('*')
        .eq('id', id)
        .single()

      if (loanError) {
        console.error('Error fetching loan:', loanError)
        navigate('/loans')
        return
      }

      setLoan(loanData)
      setEditForm({
        customer_name: loanData.customer_name,
        phone_number: loanData.phone_number,
        email_address: loanData.email_address || '',
        loan_amount: String(loanData.loan_amount),
        outstanding_balance: String(loanData.outstanding_balance),
        due_date: loanData.due_date,
        status: loanData.status,
      })

      // Fetch activity timeline
      const { data: activityData } = await supabase
        .from('activity_timeline')
        .select('*')
        .eq('loan_id', id)
        .order('created_at', { ascending: false })

      if (activityData) {
        setActivities(activityData)
      }

      setLoading(false)
    }

    fetchData()
  }, [id, navigate])

  const handleEditChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    setEditForm(prev => ({ ...prev, [name]: value }))
  }

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    const updates = {
      customer_name: editForm.customer_name,
      phone_number: editForm.phone_number,
      email_address: editForm.email_address || null,
      loan_amount: parseFloat(editForm.loan_amount),
      outstanding_balance: parseFloat(editForm.outstanding_balance),
      due_date: editForm.due_date,
      status: editForm.status,
      updated_at: new Date().toISOString(),
    }

    const { error: updateError } = await supabase
      .from('loans')
      .update(updates)
      .eq('id', id)

    if (updateError) {
      setError(updateError.message)
      return
    }

    // Log activity
    await supabase.from('activity_timeline').insert({
      loan_id: id,
      action_type: 'LOAN_UPDATED',
      description: 'Loan details updated',
      performed_by: user?.id,
    })

    // Update local state
    setLoan(prev => prev ? { ...prev, ...updates } : null)
    setShowEditModal(false)
    setSuccess('Loan updated successfully')

    // Refresh activities
    const { data: activityData } = await supabase
      .from('activity_timeline')
      .select('*')
      .eq('loan_id', id)
      .order('created_at', { ascending: false })

    if (activityData) {
      setActivities(activityData)
    }
  }

  const handleStatusChange = async (newStatus: 'Active' | 'Closed' | 'Settled') => {
    if (!loan) return

    const { error: updateError } = await supabase
      .from('loans')
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq('id', id)

    if (updateError) {
      setError(updateError.message)
      return
    }

    // Log activity
    await supabase.from('activity_timeline').insert({
      loan_id: id,
      action_type: 'STATUS_CHANGED',
      description: `Status changed from ${loan.status} to ${newStatus}`,
      performed_by: user?.id,
    })

    setLoan(prev => prev ? { ...prev, status: newStatus } : null)
    setEditForm(prev => ({ ...prev, status: newStatus }))
    setSuccess(`Status updated to ${newStatus}`)

    // Refresh activities
    const { data: activityData } = await supabase
      .from('activity_timeline')
      .select('*')
      .eq('loan_id', id)
      .order('created_at', { ascending: false })

    if (activityData) {
      setActivities(activityData)
    }
  }

  const handleSendReminder = async () => {
    if (!loan || !user) return
    
    setSendingReminder(true)
    setError('')
    setSuccess('')

    try {
      const dueDate = formatDate(loan.due_date)
      
      // Get SMS message based on template
      let smsMessage = ''
      switch (reminderTemplate) {
        case 'first':
          smsMessage = messageTemplates.firstReminder(loan.customer_name, loan.outstanding_balance, dueDate)
          break
        case 'second':
          smsMessage = messageTemplates.secondReminder(loan.customer_name, loan.outstanding_balance)
          break
        case 'final':
          smsMessage = messageTemplates.finalReminder(loan.customer_name, loan.outstanding_balance)
          break
      }

      // Get email content
      const emailContent = emailTemplates.reminder(
        loan.customer_name,
        loan.outstanding_balance,
        dueDate,
        loan.account_number
      )

      let result = { success: false, message: '' }

      // Send based on type
      if (reminderType === 'both' && loan.email_address) {
        result = await sendBoth(
          loan.phone_number,
          smsMessage,
          loan.email_address,
          emailContent.subject,
          emailContent.body
        )
      } else if (reminderType === 'sms') {
        result = await sendSMS(loan.phone_number, smsMessage)
      } else if (reminderType === 'email' && loan.email_address) {
        result = await sendEmail(loan.email_address, emailContent.subject, emailContent.body)
      }

      // Log to notifications table
      if (reminderType === 'sms' || reminderType === 'both') {
        await supabase.from('notifications').insert({
          loan_id: loan.id,
          type: 'SMS',
          status: result.success ? 'Sent' : 'Failed',
          message_content: smsMessage,
          sent_at: result.success ? new Date().toISOString() : null,
          delivery_status: result.message,
        })
      }

      if ((reminderType === 'email' || reminderType === 'both') && loan.email_address) {
        await supabase.from('notifications').insert({
          loan_id: loan.id,
          type: 'Email',
          status: result.success ? 'Sent' : 'Failed',
          message_content: `Subject: ${emailContent.subject}`,
          sent_at: result.success ? new Date().toISOString() : null,
          delivery_status: result.message,
        })
      }

      // Log activity
      await supabase.from('activity_timeline').insert({
        loan_id: loan.id,
        action_type: 'REMINDER_SENT',
        description: `${reminderTemplate.charAt(0).toUpperCase() + reminderTemplate.slice(1)} reminder sent via ${reminderType.toUpperCase()} - ${result.success ? 'Success' : 'Failed'}`,
        performed_by: user.id,
      })

      // Update loan's last_reminder_sent
      if (result.success) {
        await supabase
          .from('loans')
          .update({ last_reminder_sent: new Date().toISOString() })
          .eq('id', loan.id)

        setLoan(prev => prev ? { ...prev, last_reminder_sent: new Date().toISOString() } : null)
      }

      // Refresh activities
      const { data: activityData } = await supabase
        .from('activity_timeline')
        .select('*')
        .eq('loan_id', id)
        .order('created_at', { ascending: false })

      if (activityData) {
        setActivities(activityData)
      }

      // Show result
      if (result.success) {
        setSuccess(result.message || 'Reminder sent successfully!')
      } else {
        setError(result.message || 'Failed to send reminder')
      }

    } catch (err) {
      console.error('Reminder error:', err)
      setError('An unexpected error occurred')
    }

    setSendingReminder(false)
    setShowReminderModal(false)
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
      month: 'long',
      day: 'numeric',
    })
  }

  const formatDateTime = (dateString: string) => {
    return new Date(dateString).toLocaleString('en-NG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Active': return 'bg-green-100 text-green-800'
      case 'Closed': return 'bg-gray-100 text-gray-800'
      case 'Settled': return 'bg-blue-100 text-blue-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const canEdit = user?.role === 'Developer' || user?.role === 'Admin'

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  if (!loan) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center">
        <div className="text-gray-600">Loan not found</div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-100">
      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => navigate('/loans')} 
              className="text-gray-600 hover:text-gray-800"
            >
              ← Back
            </button>
            <h1 className="text-xl font-bold text-blue-600">Loan Details</h1>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <button
                onClick={() => setShowReminderModal(true)}
                className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition"
              >
                📤 Send Reminder
              </button>
              <button
                onClick={() => setShowEditModal(true)}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
              >
                ✏️ Edit Loan
              </button>
            </div>
          )}
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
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

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Info */}
          <div className="lg:col-span-2 space-y-6">
            {/* Customer Info Card */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Customer Information</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-gray-500">Name</p>
                  <p className="font-medium text-gray-800">{loan.customer_name}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Account Number</p>
                  <p className="font-medium text-gray-800">{loan.account_number}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Phone</p>
                  <p className="font-medium text-gray-800">{loan.phone_number}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Email</p>
                  <p className="font-medium text-gray-800">{loan.email_address || 'N/A'}</p>
                </div>
              </div>
            </div>

            {/* Loan Info Card */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Loan Information</h2>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-gray-500">Loan Amount</p>
                  <p className="font-medium text-gray-800 text-xl">{formatCurrency(loan.loan_amount)}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Outstanding Balance</p>
                  <p className="font-medium text-orange-600 text-xl">{formatCurrency(loan.outstanding_balance)}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Due Date</p>
                  <p className="font-medium text-gray-800">{formatDate(loan.due_date)}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Last Reminder</p>
                  <p className="font-medium text-gray-800">
                    {loan.last_reminder_sent ? formatDateTime(loan.last_reminder_sent) : 'Never'}
                  </p>
                </div>
              </div>
            </div>

            {/* Activity Timeline */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Activity Timeline</h2>
              {activities.length === 0 ? (
                <p className="text-gray-500 text-center py-4">No activity yet</p>
              ) : (
                <div className="space-y-4">
                  {activities.map((activity) => (
                    <div key={activity.id} className="flex gap-4 border-l-2 border-blue-200 pl-4">
                      <div>
                        <p className="font-medium text-gray-800">{activity.description}</p>
                        <p className="text-sm text-gray-500">{formatDateTime(activity.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Status Card */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Status</h2>
              <span className={`px-3 py-1 rounded-full text-sm ${getStatusBadge(loan.status)}`}>
                {loan.status}
              </span>

              {canEdit && (
                <div className="mt-4 space-y-2">
                  <p className="text-sm text-gray-500">Change Status:</p>
                  <div className="flex flex-wrap gap-2">
                    {loan.status !== 'Active' && (
                      <button
                        onClick={() => handleStatusChange('Active')}
                        className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm hover:bg-green-200"
                      >
                        Set Active
                      </button>
                    )}
                    {loan.status !== 'Settled' && (
                      <button
                        onClick={() => handleStatusChange('Settled')}
                        className="px-3 py-1 bg-blue-100 text-blue-800 rounded-full text-sm hover:bg-blue-200"
                      >
                        Set Settled
                      </button>
                    )}
                    {loan.status !== 'Closed' && (
                      <button
                        onClick={() => handleStatusChange('Closed')}
                        className="px-3 py-1 bg-gray-100 text-gray-800 rounded-full text-sm hover:bg-gray-200"
                      >
                        Set Closed
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quick Stats */}
            <div className="bg-white rounded-lg shadow p-6">
              <h2 className="text-lg font-semibold text-gray-800 mb-4">Quick Stats</h2>
              <div className="space-y-3">
                <div>
                  <p className="text-sm text-gray-500">Amount Paid</p>
                  <p className="font-medium text-green-600">
                    {formatCurrency(loan.loan_amount - loan.outstanding_balance)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Payment Progress</p>
                  <div className="w-full bg-gray-200 rounded-full h-2 mt-1">
                    <div
                      className="bg-green-600 h-2 rounded-full"
                      style={{
                        width: `${((loan.loan_amount - loan.outstanding_balance) / loan.loan_amount) * 100}%`,
                      }}
                    ></div>
                  </div>
                  <p className="text-sm text-gray-500 mt-1">
                    {(((loan.loan_amount - loan.outstanding_balance) / loan.loan_amount) * 100).toFixed(1)}% paid
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Created</p>
                  <p className="font-medium text-gray-800">{formatDate(loan.created_at)}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Edit Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">Edit Loan</h2>
                <button
                  onClick={() => setShowEditModal(false)}
                  className="text-gray-500 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleUpdate} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Customer Name</label>
                  <input
                    type="text"
                    name="customer_name"
                    value={editForm.customer_name}
                    onChange={handleEditChange}
                    required
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    name="phone_number"
                    value={editForm.phone_number}
                    onChange={handleEditChange}
                    required
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Email Address</label>
                  <input
                    type="email"
                    name="email_address"
                    value={editForm.email_address}
                    onChange={handleEditChange}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Loan Amount (₦)</label>
                    <input
                      type="number"
                      name="loan_amount"
                      value={editForm.loan_amount}
                      onChange={handleEditChange}
                      required
                      min="0"
                      step="0.01"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Outstanding (₦)</label>
                    <input
                      type="number"
                      name="outstanding_balance"
                      value={editForm.outstanding_balance}
                      onChange={handleEditChange}
                      required
                      min="0"
                      step="0.01"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    name="due_date"
                    value={editForm.due_date}
                    onChange={handleEditChange}
                    required
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
                  <select
                    name="status"
                    value={editForm.status}
                    onChange={handleEditChange}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  >
                    <option value="Active">Active</option>
                    <option value="Closed">Closed</option>
                    <option value="Settled">Settled</option>
                  </select>
                </div>

                <div className="flex gap-4 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowEditModal(false)}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {showReminderModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">Send Reminder</h2>
                <button
                  onClick={() => setShowReminderModal(false)}
                  className="text-gray-500 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-4">
                {/* Customer Info */}
                <div className="bg-gray-50 rounded-lg p-4">
                  <p className="font-medium text-gray-800">{loan?.customer_name}</p>
                  <p className="text-sm text-gray-600">📱 {loan?.phone_number}</p>
                  {loan?.email_address && (
                    <p className="text-sm text-gray-600">✉️ {loan?.email_address}</p>
                  )}
                </div>

                {/* Reminder Type */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Send Via
                  </label>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setReminderType('sms')}
                      className={`flex-1 py-2 px-4 rounded-lg border transition ${
                        reminderType === 'sms'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                      }`}
                    >
                      📱 SMS
                    </button>
                    <button
                      onClick={() => setReminderType('email')}
                      disabled={!loan?.email_address}
                      className={`flex-1 py-2 px-4 rounded-lg border transition ${
                        reminderType === 'email'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                      } ${!loan?.email_address ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      ✉️ Email
                    </button>
                    <button
                      onClick={() => setReminderType('both')}
                      disabled={!loan?.email_address}
                      className={`flex-1 py-2 px-4 rounded-lg border transition ${
                        reminderType === 'both'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-gray-700 border-gray-300 hover:border-blue-500'
                      } ${!loan?.email_address ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      📱✉️ Both
                    </button>
                  </div>
                  {!loan?.email_address && (
                    <p className="text-xs text-yellow-600 mt-1">
                      Email not available for this customer
                    </p>
                  )}
                </div>

                {/* Template Selection */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Message Template
                  </label>
                  <select
                    value={reminderTemplate}
                    onChange={(e) => setReminderTemplate(e.target.value as 'first' | 'second' | 'final')}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
                  >
                    <option value="first">First Reminder (Friendly)</option>
                    <option value="second">Second Reminder (Overdue)</option>
                    <option value="final">Final Reminder (Urgent)</option>
                  </select>
                </div>

                {/* Preview */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Message Preview
                  </label>
                  <div className="bg-gray-50 rounded-lg p-4 text-sm text-gray-700">
                    {reminderTemplate === 'first' && loan && messageTemplates.firstReminder(
                      loan.customer_name,
                      loan.outstanding_balance,
                      formatDate(loan.due_date)
                    )}
                    {reminderTemplate === 'second' && loan && messageTemplates.secondReminder(
                      loan.customer_name,
                      loan.outstanding_balance
                    )}
                    {reminderTemplate === 'final' && loan && messageTemplates.finalReminder(
                      loan.customer_name,
                      loan.outstanding_balance
                    )}
                  </div>
                </div>

                {/* Loan Info */}
                <div className="bg-orange-50 rounded-lg p-4">
                  <p className="text-sm text-orange-800">
                    <strong>Outstanding:</strong> {loan && formatCurrency(loan.outstanding_balance)}
                  </p>
                  <p className="text-sm text-orange-800">
                    <strong>Due Date:</strong> {loan && formatDate(loan.due_date)}
                  </p>
                </div>
              </div>

              <div className="flex gap-4 mt-6">
                <button
                  onClick={() => setShowReminderModal(false)}
                  className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSendReminder}
                  disabled={sendingReminder}
                  className="flex-1 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {sendingReminder ? 'Sending...' : '📤 Send Reminder'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}