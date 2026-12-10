'use client';

import React, { useRef, useEffect, useState, useMemo } from 'react';
import { StrikeRow } from '../backend/types';
import { formatIndian, formatPrice, formatSignedIndian, formatSignedPrice } from './formatters';

interface OptionChainTableProps {
  rows: StrikeRow[];
  spot: number;
  expandedView: boolean;
  selectedStrike: number | null;
  onSelectStrike: (strike: number) => void;
  searchQuery: string;
}

export function OptionChainTable({
  rows,
  spot,
  expandedView,
  selectedStrike,
  onSelectStrike,
  searchQuery,
}: OptionChainTableProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const atmRowRef = useRef<HTMLTableRowElement>(null);

  // Filter rows based on search query
  const filteredRows = useMemo(() => {
    if (!searchQuery.trim()) return rows;
    const q = searchQuery.replace(/,/g, '').trim();
    return rows.filter((r) => r.strike.toString().includes(q));
  }, [rows, searchQuery]);

  // Find ATM strike closest to spot
  const atmStrike = useMemo(() => {
    if (!rows || rows.length === 0 || spot <= 0) return null;
    let closest = rows[0].strike;
    let minDiff = Math.abs(rows[0].strike - spot);

    for (let i = 1; i < rows.length; i++) {
      const diff = Math.abs(rows[i].strike - spot);
      if (diff < minDiff) {
        minDiff = diff;
        closest = rows[i].strike;
      }
    }
    return closest;
  }, [rows, spot]);

  // Max OI for relative depth bar visualization
  const maxOi = useMemo(() => {
    let m = 1;
    for (const r of filteredRows) {
      if (r.ce.oi > m) m = r.ce.oi;
      if (r.pe.oi > m) m = r.pe.oi;
    }
    return m;
  }, [filteredRows]);

  // Keyboard navigation inside table
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        if (filteredRows.length > 0) {
          const idx = filteredRows.findIndex((r) => r.strike === selectedStrike);
          const next = idx === -1 || idx >= filteredRows.length - 1 ? 0 : idx + 1;
          onSelectStrike(filteredRows[next].strike);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        if (filteredRows.length > 0) {
          const idx = filteredRows.findIndex((r) => r.strike === selectedStrike);
          const prev = idx <= 0 ? filteredRows.length - 1 : idx - 1;
          onSelectStrike(filteredRows[prev].strike);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filteredRows, selectedStrike, onSelectStrike]);

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-x-auto overflow-y-auto pb-24 bg-[#F8FAFC]"
      style={{ maxHeight: 'calc(100vh - 110px)' }}
    >
      <table className="w-full border-collapse font-mono text-[11px] leading-tight select-none border-b border-slate-200">
        {/* Sticky Header Group */}
        <thead className="sticky top-0 z-20 bg-white shadow-xs">
          {/* Group Header Strip: CALLS | STRIKE | PUTS */}
          <tr className="border-b border-slate-200 text-center font-bold tracking-wider text-xs">
            <th
              colSpan={expandedView ? 8 : 3}
              className="bg-emerald-50/70 py-1.5 text-emerald-800 border-r border-slate-200"
            >
              ◄─────────────── CALLS ───────────────►
            </th>
            <th className="bg-slate-100 px-3 py-1.5 text-slate-900 font-extrabold border-r border-slate-200">
              STRIKE
            </th>
            <th
              colSpan={expandedView ? 8 : 3}
              className="bg-rose-50/70 py-1.5 text-rose-800"
            >
              ◄─────────────── PUTS ────────────────►
            </th>
          </tr>

          {/* Individual Column Headers (Excel Spreadsheet Grid Style) */}
          <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-700 font-semibold">
            {/* CALL SIDE */}
            <th className="px-2.5 py-1.5 text-right border-r border-slate-200">
              CALL OI
            </th>
            <th className="px-2 py-1.5 text-right border-r border-slate-200">
              CHG OI
            </th>
            <th className="px-2 py-1.5 text-right border-r border-slate-200">
              VOLUME
            </th>

            {expandedView && (
              <>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  IV
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  LTP
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  CHNG
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  BID
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  ASK
                </th>
              </>
            )}

            {/* CENTER STRIKE */}
            <th className="bg-slate-100 px-3 py-1.5 text-center font-black text-slate-900 border-r border-slate-200">
              STRIKE
            </th>

            {/* PUT SIDE */}
            {expandedView && (
              <>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  BID
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  ASK
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  CHNG
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  LTP
                </th>
                <th className="px-2 py-1.5 text-right border-r border-slate-200">
                  IV
                </th>
              </>
            )}

            <th className="px-2 py-1.5 text-right border-r border-slate-200">
              VOLUME
            </th>
            <th className="px-2 py-1.5 text-right border-r border-slate-200">
              CHG OI
            </th>
            <th className="px-2.5 py-1.5 text-right">
              PUT OI
            </th>
          </tr>
        </thead>

        {/* Continuous Smooth Scroll Body (No Pagination) */}
        <tbody className="divide-y divide-slate-100 bg-white">
          {filteredRows.map((row) => {
            const isAtm = row.strike === atmStrike;
            const isSelected = row.strike === selectedStrike;
            const isCallItm = spot > 0 && row.strike < spot;
            const isPutItm = spot > 0 && row.strike > spot;

            const callOiWidth = Math.min(100, Math.round((row.ce.oi / maxOi) * 100));
            const putOiWidth = Math.min(100, Math.round((row.pe.oi / maxOi) * 100));

            // Clean white-theme row background styles
            let rowBaseClass = isSelected
              ? 'bg-blue-50/80 ring-1 ring-blue-400'
              : isAtm
              ? 'bg-amber-50/60 font-semibold border-y-2 border-amber-400'
              : 'hover:bg-slate-50/80';

            const callItmBg = isCallItm && !isAtm && !isSelected ? 'bg-emerald-50/30' : '';
            const putItmBg = isPutItm && !isAtm && !isSelected ? 'bg-rose-50/30' : '';

            return (
              <tr
                key={row.strike}
                ref={isAtm ? atmRowRef : undefined}
                data-strike={row.strike}
                onClick={() => onSelectStrike(row.strike)}
                className={`cursor-pointer transition-colors duration-75 ${rowBaseClass}`}
              >
                {/* CALL OI with Depth Bar */}
                <td className={`relative px-2.5 py-1 text-right border-r border-slate-100 ${callItmBg}`}>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0.5 right-0 rounded-l bg-emerald-500/10"
                    style={{ width: `${callOiWidth}%` }}
                  />
                  <span className="relative z-10 font-bold text-slate-900">
                    {formatIndian(row.ce.oi)}
                  </span>
                </td>

                {/* CALL CHG OI */}
                <td
                  className={`px-2 py-1 text-right border-r border-slate-100 ${callItmBg} ${
                    row.ce.chng_in_oi > 0
                      ? 'text-emerald-600 font-bold'
                      : row.ce.chng_in_oi < 0
                      ? 'text-rose-600 font-bold'
                      : 'text-slate-400'
                  }`}
                >
                  {formatSignedIndian(row.ce.chng_in_oi)}
                </td>

                {/* CALL VOLUME */}
                <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-600 ${callItmBg}`}>
                  {formatIndian(row.ce.volume)}
                </td>

                {/* EXPANDED CALL COLUMNS */}
                {expandedView && (
                  <>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-500 ${callItmBg}`}>
                      {formatPrice(row.ce.iv)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 font-bold text-slate-900 ${callItmBg}`}>
                      {formatPrice(row.ce.ltp)}
                    </td>
                    <td
                      className={`px-2 py-1 text-right border-r border-slate-100 font-semibold ${callItmBg} ${
                        row.ce.chng > 0
                          ? 'text-emerald-600'
                          : row.ce.chng < 0
                          ? 'text-rose-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {formatSignedPrice(row.ce.chng)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-700 ${callItmBg}`}>
                      {formatPrice(row.ce.bid)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-200 text-slate-700 ${callItmBg}`}>
                      {formatPrice(row.ce.ask)}
                    </td>
                  </>
                )}

                {/* CENTER STRIKE */}
                <td
                  className={`px-3 py-1 text-center font-black border-r border-slate-200 ${
                    isAtm
                      ? 'bg-amber-100/80 text-amber-900 border-x-2 border-amber-400'
                      : 'bg-slate-100/70 text-slate-900'
                  }`}
                >
                  {formatIndian(row.strike)}
                  {isAtm && (
                    <span className="ml-1 rounded bg-amber-200/80 px-1 py-0.2 text-[9px] text-amber-950 font-bold uppercase">
                      ATM
                    </span>
                  )}
                </td>

                {/* EXPANDED PUT COLUMNS */}
                {expandedView && (
                  <>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-700 ${putItmBg}`}>
                      {formatPrice(row.pe.bid)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-700 ${putItmBg}`}>
                      {formatPrice(row.pe.ask)}
                    </td>
                    <td
                      className={`px-2 py-1 text-right border-r border-slate-100 font-semibold ${putItmBg} ${
                        row.pe.chng > 0
                          ? 'text-emerald-600'
                          : row.pe.chng < 0
                          ? 'text-rose-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {formatSignedPrice(row.pe.chng)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 font-bold text-slate-900 ${putItmBg}`}>
                      {formatPrice(row.pe.ltp)}
                    </td>
                    <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-500 ${putItmBg}`}>
                      {formatPrice(row.pe.iv)}
                    </td>
                  </>
                )}

                {/* PUT VOLUME */}
                <td className={`px-2 py-1 text-right border-r border-slate-100 text-slate-600 ${putItmBg}`}>
                  {formatIndian(row.pe.volume)}
                </td>

                {/* PUT CHG OI */}
                <td
                  className={`px-2 py-1 text-right border-r border-slate-100 ${putItmBg} ${
                    row.pe.chng_in_oi > 0
                      ? 'text-emerald-600 font-bold'
                      : row.pe.chng_in_oi < 0
                      ? 'text-rose-600 font-bold'
                      : 'text-slate-400'
                  }`}
                >
                  {formatSignedIndian(row.pe.chng_in_oi)}
                </td>

                {/* PUT OI with Depth Bar */}
                <td className={`relative px-2.5 py-1 text-right ${putItmBg}`}>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0.5 left-0 rounded-r bg-rose-500/10"
                    style={{ width: `${putOiWidth}%` }}
                  />
                  <span className="relative z-10 font-bold text-slate-900">
                    {formatIndian(row.pe.oi)}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
