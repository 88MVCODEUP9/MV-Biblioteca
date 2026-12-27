import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';

const downloads = () => screen.queryAllByRole('button', { name: /Baixar para ler offline/ });
const fileInput = () => document.querySelector('input[type="file"]');

describe('site e app', () => {
  afterEach(() => { cleanup(); delete window.Android; });
  it('site: sem abrir arquivo e sem baixar', () => {
    render(<App />);
    expect(fileInput()).toBeNull();
    expect(downloads()).toHaveLength(0);
  });
  it('app: com baixar e sem abrir arquivo', () => {
    window.Android = {};
    render(<App />);
    expect(fileInput()).toBeNull();
    expect(downloads().length).toBeGreaterThan(0);
  });
});
