import { describe, expect, it } from 'vitest';
import {
  canLoginDuringMaintenance,
  canRegisterDuringMaintenance,
  createDefaultMaintenanceConfig,
  evaluateMaintenanceAccess,
  isSectionUnderMaintenance,
  normalizeMaintenanceConfig,
  updateMaintenanceSchema,
} from '@/modules/maintenance/types';

describe('Manutenção Global e por Aba — regras de acesso e RBAC', () => {
  it('bloqueia cadastro e login de USER durante manutenção global, mas libera ADMIN', () => {
    const globalOn = normalizeMaintenanceConfig({
      globalMaintenance: true,
      globalMessage: 'Atualização programada do banco de dados.',
    });

    expect(canRegisterDuringMaintenance(globalOn)).toBe(false);
    expect(canLoginDuringMaintenance(globalOn, 'USER')).toBe(false);
    expect(canLoginDuringMaintenance(globalOn, null)).toBe(false);
    expect(canLoginDuringMaintenance(globalOn, 'ADMIN')).toBe(true);

    const userDecision = evaluateMaintenanceAccess(globalOn, 'USER', 'provas');
    expect(userDecision.blocked).toBe(true);
    if (userDecision.blocked) {
      expect(userDecision.scope).toBe('GLOBAL');
      expect(userDecision.message).toContain('Atualização programada');
    }

    const adminDecision = evaluateMaintenanceAccess(globalOn, 'ADMIN', 'provas');
    expect(adminDecision.blocked).toBe(false);
    if (!adminDecision.blocked) {
      expect(adminDecision.adminBypassScope).toBe('GLOBAL');
    }
  });

  it('permite cadastro e login normais quando manutenção global está desativada', () => {
    const normal = createDefaultMaintenanceConfig();

    expect(canRegisterDuringMaintenance(normal)).toBe(true);
    expect(canLoginDuringMaintenance(normal, 'USER')).toBe(true);
    expect(canLoginDuringMaintenance(normal, 'ADMIN')).toBe(true);
    expect(evaluateMaintenanceAccess(normal, 'USER', 'questoes').blocked).toBe(false);
  });

  it('bloqueia aba específica para USER mantendo outras abas livres e ADMIN liberado', () => {
    const sectionOnly = normalizeMaintenanceConfig({
      globalMaintenance: false,
      sectionsMaintenance: {
        questoes: { enabled: true, message: 'Reindexando banco de questões.' },
        notas_corte: { enabled: false, message: null },
      },
    });

    expect(isSectionUnderMaintenance(sectionOnly, 'questoes')).toBe(true);
    expect(isSectionUnderMaintenance(sectionOnly, 'provas')).toBe(false);
    expect(isSectionUnderMaintenance(sectionOnly, 'notas_corte')).toBe(false);

    // USER bloqueado em /questoes
    const userOnQuestoes = evaluateMaintenanceAccess(sectionOnly, 'USER', 'questoes');
    expect(userOnQuestoes.blocked).toBe(true);
    if (userOnQuestoes.blocked) {
      expect(userOnQuestoes.scope).toBe('SECTION');
      expect(userOnQuestoes.message).toBe('Reindexando banco de questões.');
    }

    // USER liberado nas demais abas
    const userOnProvas = evaluateMaintenanceAccess(sectionOnly, 'USER', 'provas');
    expect(userOnProvas.blocked).toBe(false);

    // ADMIN liberado em /questoes com aviso de bypass
    const adminOnQuestoes = evaluateMaintenanceAccess(sectionOnly, 'ADMIN', 'questoes');
    expect(adminOnQuestoes.blocked).toBe(false);
    if (!adminOnQuestoes.blocked) {
      expect(adminOnQuestoes.adminBypassScope).toBe('SECTION');
    }
  });

  it('valida payload de atualização de manutenção com Zod', () => {
    const valid = updateMaintenanceSchema.safeParse({
      globalMaintenance: false,
      globalMessage: null,
      sections: {
        provas: { enabled: false, message: null },
        adicionar_prova: { enabled: false, message: null },
        questoes: { enabled: true, message: 'Em ajuste' },
        desempenho: { enabled: false, message: null },
        notas_corte: { enabled: false, message: null },
      },
    });
    expect(valid.success).toBe(true);

    const invalid = updateMaintenanceSchema.safeParse({
      globalMaintenance: 'sim',
      sections: {},
    });
    expect(invalid.success).toBe(false);
  });
});
