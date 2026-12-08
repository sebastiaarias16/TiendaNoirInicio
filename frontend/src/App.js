import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import CartDrawer from './components/CartDrawer';
import ScrollToTop from './components/ScrollToTop';
import Home from './pages/Home';
import Products from './pages/Products';
import ProductDetail from './pages/ProductDetail';
import Checkout from './pages/Checkout';
import Login from './pages/Login';
import Register from './pages/Register';
import Verify from './pages/Verify';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import Orders from './pages/Orders';
import PaymentStatus from './pages/PaymentStatus';
import FirstAccess from './pages/FirstAccess';
import AdminVipLeads from './pages/AdminVipLeads';
import PrivacyPolicy from './pages/PrivacyPolicy';
import { getUser, logout } from './api/auth';
import './App.css';

const App = () => {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user')) || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const syncUser = async () => {
      const loggedUser = await getUser();
      if (loggedUser) {
        setUser(loggedUser);
      }
    };
    syncUser();
  }, []);

  const handleLogout = () => {
    logout();
    setUser(null);
  };

  return (
    <Router>
      <ScrollToTop />
      <div className="app-wrapper">
        <Navbar user={user} onLogout={handleLogout} />
        <CartDrawer />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/products" element={<Products />} />
          <Route path="/products/:id" element={<ProductDetail />} />
          <Route path="/collections" element={<Products />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/login" element={<Login setUser={setUser} />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password/:token" element={<ResetPassword />} />
          <Route path="/verify/:token" element={<Verify />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/first-access" element={<FirstAccess />} />
          <Route path="/admin/vip-leads" element={<AdminVipLeads user={user} />} />
          <Route path="/politica-de-privacidad" element={<PrivacyPolicy />} />
          <Route path="/privacidad" element={<PrivacyPolicy />} />
          <Route path="/payment/status" element={<PaymentStatus />} />
          <Route path="/payment/success" element={<PaymentStatus />} />
          <Route path="/payment/pending" element={<PaymentStatus />} />
          <Route path="/payment/failed" element={<PaymentStatus />} />
        </Routes>
      </div>
    </Router>
  );
};

export default App;
