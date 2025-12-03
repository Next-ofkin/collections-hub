import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Login from './pages/Login'
import Signup from './pages/Signup'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import UserManagement from './pages/UserManagement'
import Loans from './pages/Loans'
import AddLoan from './pages/AddLoan'
import LoanDetail from './pages/LoanDetail'
import ImportLoans from './pages/ImportLoans'
import Templates from './pages/Templates'
import NotificationHistory from './pages/NotificationHistory'
import Settings from './pages/Settings'
import Analytics from './pages/Analytics'





function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/users" element={<UserManagement />} />
        <Route path="/loans" element={<Loans />} />
        <Route path="/loans/new" element={<AddLoan />} />
        <Route path="/loans/import" element={<ImportLoans />} />
        <Route path="/loans/:id" element={<LoanDetail />} />
        <Route path="/templates" element={<Templates />} />
        <Route path="/notifications" element={<NotificationHistory />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/analytics" element={<Analytics />} />
      </Routes>
    </BrowserRouter>
  )
}

export default App