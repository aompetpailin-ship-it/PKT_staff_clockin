import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { generateCsvExport } from '@/lib/pnl/csvParser';
import { buildTransactionsWhere, loadPnlScope, mapPrismaTxToDto } from '@/lib/pnl/server';

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const monthYear = url.searchParams.get('month');
    const type = url.searchParams.get('type');
    const category = url.searchParams.get('category');
    const channel = url.searchParams.get('channel');
    const source = url.searchParams.get('source');
    const q = url.searchParams.get('q');

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const where = buildTransactionsWhere({
      scopedBranchIds: scope.scopedBranchIds,
      permittedBranches: scope.permittedBranches,
      monthYear,
      type,
      category,
      channel,
      source,
      q,
    });

    const rows = await prisma.pnlTransaction.findMany({
      where,
      orderBy: [{ dateStr: 'asc' }, { createdAt: 'asc' }],
    });

    const csvString = generateCsvExport(
      rows.map((r) => {
        const dto = mapPrismaTxToDto(r, scope.branchById);
        return {
          id: dto.legacyId || dto.id,
          dateStr: dto.dateStr,
          branchName: dto.branchName,
          type: dto.type,
          source: dto.source,
          categoryOrChannelLabel: dto.categoryOrChannelLabel,
          amount: dto.amount,
          description: dto.description,
        };
      })
    );

    const branchTag = scope.selectedBranch?.slug || 'all-branches';
    const monthTag = monthYear || 'all-months';
    const filename = `pom_khor_thod_pnl_${branchTag}_${monthTag}.csv`;

    return new NextResponse(csvString, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/transactions/export Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถส่งออกไฟล์ CSV ได้' },
      { status: 500 }
    );
  }
}
