import { Route, Routes } from 'react-router-dom';
import { BlueprintsPage } from '@/blueprints/page/BlueprintsPage';

export function BlueprintsRoutes() {
  return (
    <Routes>
      <Route index element={<BlueprintsPage />} />
    </Routes>
  );
}
