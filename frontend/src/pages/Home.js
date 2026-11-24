import React from 'react';
import Hero from '../components/Hero';
import BrandStatement from '../components/BrandStatement';
import DropShowcase from '../components/DropShowcase';
import About from '../components/About';
import Manifesto from '../components/Manifesto';
import EarlyAccess from '../components/EarlyAccess';
import Footer from '../components/Footer';
import '../styles/Home.css';

const Home = () => {
  return (
    <main className="home-container" id="main-content">
      {/* 1. Campaign Hero: Evolution is Discipline & Logo */}
      <Hero />

      {/* 2. Presentación de Marca: Filosofía, Disciplina y Símbolo de la Pantera */}
      <BrandStatement />

      {/* 3. Colección ORIGEN — Collection 001: 3 Referencias Oficiales */}
      <DropShowcase />

      {/* 4. The Build / Historia de la Marca y Fundadores */}
      <About />

      {/* 5. Manifiesto NOIR */}
      <Manifesto />

      {/* 6. First Access / Acceso VIP Preferencial */}
      <EarlyAccess />

      {/* 7. Footer Editorial */}
      <Footer />
    </main>
  );
};

export default Home;
