import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useNavigate } from 'react-router-dom'
import { Toast, useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'

interface ReminderSchedule {
  id: string
  name: string
  days_before_due: number
  template_id: string | null
  send_sms: boolean
  send_email: boolean
  is_active: boolean
  created_at: string
}

interface Template {
  id: string
  name: string
  type: 'SMS' | 'Email'
  category: string
  is_default: boolean
}

interface UserProfile {
  id: string
  role: 'Developer' | 'Admin' | 'Viewer'
}

export default function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
  const { confirm, ConfirmDialog } = useConfirm()
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingReminder, setTestingReminder] = useState(false)

  // Schedules
  const [schedules, setSchedules] = useState<ReminderSchedule[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [editSchedule, setEditSchedule] = useState<ReminderSchedule | null>(null)
  const [newSchedule, setNewSchedule] = useState({
    name: '',
    days_before_due: 3,
    template_id: '',
    send_sms: true,
    send_email: true,
    is_active: true,
  })

  // Active tab
  const [activeTab, setActiveTab] = useState<'schedules' | 'general'>('schedules')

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
      if (userData.role === 'Viewer') {
        navigate('/dashboard')
        return
      }
    }

    // Fetch schedules
    const { data: schedulesData } = await supabase
      .from('reminder_schedules')
      .select('*')
      .order('days_before_due', { ascending: false })

    if (schedulesData) {
      setSchedules(schedulesData)
    }

    // Fetch templates
    const { data: templatesData } = await supabase
      .from('message_templates')
      .select('id, name, type, category, is_default')
      .order('name')

    if (templatesData) {
      setTemplates(templatesData)
    }

    setLoading(false)
  }

  const handleSaveSchedule = async () => {
    setSaving(true)

    const scheduleData = editSchedule || newSchedule

    if (!scheduleData.name) {
      toast.error('Schedule name is required')
      setSaving(false)
      return
    }

    if (editSchedule) {
      // Update existing
      const { error } = await supabase
        .from('reminder_schedules')
        .update({
          name: editSchedule.name,
          days_before_due: editSchedule.days_before_due,
          template_id: editSchedule.template_id || null,
          send_sms: editSchedule.send_sms,
          send_email: editSchedule.send_email,
          is_active: editSchedule.is_active,
        })
        .eq('id', editSchedule.id)

      if (error) {
        toast.error('Failed to update schedule: ' + error.message)
      } else {
        toast.success('Schedule updated!')
        setEditSchedule(null)
        setShowScheduleModal(false)
        fetchData()
      }
    } else {
      // Create new
      const { error } = await supabase
        .from('reminder_schedules')
        .insert({
          name: newSchedule.name,
          days_before_due: newSchedule.days_before_due,
          template_id: newSchedule.template_id || null,
          send_sms: newSchedule.send_sms,
          send_email: newSchedule.send_email,
          is_active: newSchedule.is_active,
        })

      if (error) {
        toast.error('Failed to create schedule: ' + error.message)
      } else {
        toast.success('Schedule created!')
        setNewSchedule({
          name: '',
          days_before_due: 3,
          template_id: '',
          send_sms: true,
          send_email: true,
          is_active: true,
        })
        setShowScheduleModal(false)
        fetchData()
      }
    }

    setSaving(false)
  }

  const handleDeleteSchedule = async (schedule: ReminderSchedule) => {
    const confirmed = await confirm({
      title: 'Delete Schedule',
      message: `Are you sure you want to delete "${schedule.name}"?`,
      confirmText: 'Delete',
      type: 'danger',
    })

    if (!confirmed) return

    const { error } = await supabase
      .from('reminder_schedules')
      .delete()
      .eq('id', schedule.id)

    if (error) {
      toast.error('Failed to delete: ' + error.message)
    } else {
      toast.success('Schedule deleted!')
      fetchData()
    }
  }

  const handleToggleActive = async (schedule: ReminderSchedule) => {
    const { error } = await supabase
      .from('reminder_schedules')
      .update({ is_active: !schedule.is_active })
      .eq('id', schedule.id)

    if (error) {
      toast.error('Failed to update: ' + error.message)
    } else {
      toast.success(schedule.is_active ? 'Schedule disabled' : 'Schedule enabled')
      fetchData()
    }
  }

  const handleTestAutoReminder = async () => {
    setTestingReminder(true)

    try {
      const { data, error } = await supabase.functions.invoke('auto-reminder')

      if (error) throw error

      if (data?.success) {
        toast.success(`Auto-reminder completed! SMS: ${data.results.smsSent}, Email: ${data.results.emailSent}`)
      } else {
        toast.error(data?.message || 'Auto-reminder failed')
      }
    } catch (err) {
      console.error('Test error:', err)
      toast.error('Failed to run auto-reminder')
    }

    setTestingReminder(false)
  }

  const getDaysLabel = (days: number) => {
    if (days > 0) return `${days} day${days > 1 ? 's' : ''} before due`
    if (days === 0) return 'On due date'
    return `${Math.abs(days)} day${Math.abs(days) > 1 ? 's' : ''} overdue`
  }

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
      {ConfirmDialog}

      <nav className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/dashboard')}
              className="text-gray-600 hover:text-gray-800"
            >
              ← Dashboard
            </button>
            <h1 className="text-xl font-bold text-blue-600">⚙️ Settings</h1>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {/* Tabs */}
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setActiveTab('schedules')}
            className={`px-4 py-2 rounded-lg font-medium transition ${
              activeTab === 'schedules'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            ⏰ Reminder Schedules
          </button>
          <button
            onClick={() => setActiveTab('general')}
            className={`px-4 py-2 rounded-lg font-medium transition ${
              activeTab === 'general'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            🏢 General Settings
          </button>
        </div>

        {activeTab === 'schedules' && (
          <>
            {/* Info Card */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
              <h3 className="font-medium text-blue-800 mb-2">⏰ Automated Reminders</h3>
              <p className="text-sm text-blue-700">
                Configure when automatic reminders are sent to customers. The system checks daily at 8:00 AM and sends reminders based on these schedules.
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex justify-between items-center mb-6">
              <button
                onClick={() => {
                  setEditSchedule(null)
                  setShowScheduleModal(true)
                }}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition"
              >
                + Add Schedule
              </button>
              <button
                onClick={handleTestAutoReminder}
                disabled={testingReminder}
                className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition disabled:opacity-50"
              >
                {testingReminder ? '⏳ Running...' : '▶️ Run Now (Test)'}
              </button>
            </div>

            {/* Schedules List */}
            <div className="bg-white rounded-lg shadow overflow-hidden">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Timing</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Channels</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Template</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {schedules.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                        No schedules configured. Click "Add Schedule" to create one.
                      </td>
                    </tr>
                  ) : (
                    schedules.map((schedule) => (
                      <tr key={schedule.id} className="hover:bg-gray-50">
                        <td className="px-4 py-4">
                          <button
                            onClick={() => handleToggleActive(schedule)}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
                              schedule.is_active ? 'bg-green-500' : 'bg-gray-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                                schedule.is_active ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </td>
                        <td className="px-4 py-4 font-medium text-gray-800">
                          {schedule.name}
                        </td>
                        <td className="px-4 py-4">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            schedule.days_before_due > 0
                              ? 'bg-green-100 text-green-800'
                              : schedule.days_before_due === 0
                              ? 'bg-yellow-100 text-yellow-800'
                              : 'bg-red-100 text-red-800'
                          }`}>
                            {getDaysLabel(schedule.days_before_due)}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex gap-2">
                            {schedule.send_sms && (
                              <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded text-xs">📱 SMS</span>
                            )}
                            {schedule.send_email && (
                              <span className="bg-purple-100 text-purple-800 px-2 py-0.5 rounded text-xs">✉️ Email</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-sm text-gray-600">
                          {schedule.template_id
                            ? templates.find(t => t.id === schedule.template_id)?.name || 'Custom'
                            : 'Default'}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex gap-2">
                            <button
                              onClick={() => {
                                setEditSchedule(schedule)
                                setShowScheduleModal(true)
                              }}
                              className="text-blue-600 hover:text-blue-800 text-sm"
                            >
                              Edit
                            </button>
                            {user?.role === 'Developer' && (
                              <button
                                onClick={() => handleDeleteSchedule(schedule)}
                                className="text-red-600 hover:text-red-800 text-sm"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {activeTab === 'general' && (
          <div className="bg-white rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-6">🏢 Company Settings</h2>

            <div className="space-y-6">
              {/* Company Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Company Name</label>
                  <input
                    type="text"
                    defaultValue="NOLT Finance"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Support Email</label>
                  <input
                    type="email"
                    defaultValue="support@noltfinance.com"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* API Status */}
              <div>
                <h3 className="text-md font-medium text-gray-800 mb-3">📡 API Status</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-gray-50 rounded-lg p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">Termii SMS</span>
                      <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs">✅ Connected</span>
                    </div>
                    <p className="text-sm text-gray-500 mt-1">Sender ID: NOLT Finance</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">Resend Email</span>
                      <span className="bg-green-100 text-green-800 px-2 py-1 rounded text-xs">✅ Connected</span>
                    </div>
                    <p className="text-sm text-gray-500 mt-1">Domain: push.noltfinance.com</p>
                  </div>
                </div>
              </div>

              {/* Notification Preferences */}
              <div>
                <h3 className="text-md font-medium text-gray-800 mb-3">🔔 Notification Preferences</h3>
                <div className="space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" defaultChecked className="w-4 h-4 text-blue-600 rounded" />
                    <span className="text-gray-700">Notify admins on new user signup</span>
                  </label>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" defaultChecked className="w-4 h-4 text-blue-600 rounded" />
                    <span className="text-gray-700">Send daily summary email</span>
                  </label>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" defaultChecked className="w-4 h-4 text-blue-600 rounded" />
                    <span className="text-gray-700">Alert on failed notifications</span>
                  </label>
                </div>
              </div>

              <div className="pt-4">
                <button className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700 transition">
                  Save Settings
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Schedule Modal */}
      {showScheduleModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-gray-800">
                  {editSchedule ? 'Edit Schedule' : 'Add Schedule'}
                </h2>
                <button
                  onClick={() => {
                    setShowScheduleModal(false)
                    setEditSchedule(null)
                  }}
                  className="text-gray-500 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-4">
                {/* Name */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Schedule Name</label>
                  <input
                    type="text"
                    value={editSchedule?.name || newSchedule.name}
                    onChange={(e) => {
                      if (editSchedule) {
                        setEditSchedule({ ...editSchedule, name: e.target.value })
                      } else {
                        setNewSchedule({ ...newSchedule, name: e.target.value })
                      }
                    }}
                    placeholder="e.g., 3 Days Before Due"
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Days Before Due */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Timing</label>
                  <select
                    value={editSchedule?.days_before_due ?? newSchedule.days_before_due}
                    onChange={(e) => {
                      const value = parseInt(e.target.value)
                      if (editSchedule) {
                        setEditSchedule({ ...editSchedule, days_before_due: value })
                      } else {
                        setNewSchedule({ ...newSchedule, days_before_due: value })
                      }
                    }}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value={14}>14 days before due</option>
                    <option value={7}>7 days before due</option>
                    <option value={5}>5 days before due</option>
                    <option value={3}>3 days before due</option>
                    <option value={2}>2 days before due</option>
                    <option value={1}>1 day before due</option>
                    <option value={0}>On due date</option>
                    <option value={-1}>1 day overdue</option>
                    <option value={-3}>3 days overdue</option>
                    <option value={-7}>7 days overdue</option>
                    <option value={-14}>14 days overdue</option>
                  </select>
                </div>

                {/* Template */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Template (Optional)</label>
                  <select
                    value={editSchedule?.template_id || newSchedule.template_id}
                    onChange={(e) => {
                      if (editSchedule) {
                        setEditSchedule({ ...editSchedule, template_id: e.target.value })
                      } else {
                        setNewSchedule({ ...newSchedule, template_id: e.target.value })
                      }
                    }}
                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="">Use Default Template</option>
                    {templates.filter(t => t.type === 'SMS').map(t => (
                      <option key={t.id} value={t.id}>
                        📱 {t.name} {t.is_default ? '⭐' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Channels */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Send Via</label>
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editSchedule?.send_sms ?? newSchedule.send_sms}
                        onChange={(e) => {
                          if (editSchedule) {
                            setEditSchedule({ ...editSchedule, send_sms: e.target.checked })
                          } else {
                            setNewSchedule({ ...newSchedule, send_sms: e.target.checked })
                          }
                        }}
                        className="w-4 h-4 text-blue-600 rounded"
                      />
                      <span>📱 SMS</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editSchedule?.send_email ?? newSchedule.send_email}
                        onChange={(e) => {
                          if (editSchedule) {
                            setEditSchedule({ ...editSchedule, send_email: e.target.checked })
                          } else {
                            setNewSchedule({ ...newSchedule, send_email: e.target.checked })
                          }
                        }}
                        className="w-4 h-4 text-blue-600 rounded"
                      />
                      <span>✉️ Email</span>
                    </label>
                  </div>
                </div>

                {/* Active */}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editSchedule?.is_active ?? newSchedule.is_active}
                    onChange={(e) => {
                      if (editSchedule) {
                        setEditSchedule({ ...editSchedule, is_active: e.target.checked })
                      } else {
                        setNewSchedule({ ...newSchedule, is_active: e.target.checked })
                      }
                    }}
                    className="w-4 h-4 text-blue-600 rounded"
                  />
                  <span>Active (will send reminders)</span>
                </label>

                <div className="flex gap-4 pt-4">
                  <button
                    onClick={() => {
                      setShowScheduleModal(false)
                      setEditSchedule(null)
                    }}
                    className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveSchedule}
                    disabled={saving}
                    className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                  >
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}