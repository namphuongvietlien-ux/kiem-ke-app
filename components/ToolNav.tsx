'use client';

import React from 'react';

const LINKS = [
  { href: '/', label: 'Kiểm kê' },
  { href: '/bien-ban', label: 'Biên bản K9' },
  { href: '/phan-tich', label: 'Phân tích' },
  { href: '/can-tru', label: 'Cấn trừ' },
  { href: '/ke-toan', label: 'Kế toán xác nhận' },
  { href: '/misa-adjust', label: 'MISA' },
  { href: '/misa-transfer', label: 'Điều chuyển Q7' },
  { href: '/sua-ton', label: 'Sửa tồn PM' },
];

export default function ToolNav({ current }: { current?: string }) {
  return (
    <nav className="d-flex flex-wrap gap-2 mb-3">
      {LINKS.map((l) => (
        <a
          key={l.href}
          href={l.href}
          className={`btn btn-sm fw-bold ${current === l.href ? 'btn-primary' : 'btn-outline-secondary'}`}
        >
          {l.label}
        </a>
      ))}
    </nav>
  );
}
