'use client';

import React from 'react';

const LINKS = [
  { href: '/', label: 'Kiểm kê' },
  { href: '/bien-ban', label: 'Biên bản K9' },
  { href: '/phan-tich', label: 'Phân tích' },
  { href: '/can-tru', label: 'Cấn trừ' },
  { href: '/ban-du', label: 'Bán dư (A>B)' },
  { href: '/ke-toan', label: 'Kế toán xác nhận' },
  { href: '/misa-adjust', label: 'MISA' },
  { href: '/misa-transfer', label: 'Điều chuyển Q7' },
  { href: '/chenh-lech-q7', label: 'Chênh lệch Q7' },
  { href: '/cap-nhat-ban', label: 'Cập nhật bán hàng' },
  { href: '/sua-ton', label: 'Sửa tồn PM' },
  { href: '/sua-kiem-lai', label: 'Sửa kiểm lại' },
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
