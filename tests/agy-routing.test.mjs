import test from 'node:test';
import { hostScenario } from './coordination-fixture.mjs';

test('AGY requires an acknowledged CLI handoff and never synthesizes child activity', t => hostScenario(t, 'agy'));
