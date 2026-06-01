/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CameraView } from './components/CameraView';

export default function App() {
  return (
    <main className="w-screen h-screen overflow-hidden bg-slate-950 flex flex-col justify-center items-center">
      <CameraView />
    </main>
  );
}

