const db = new Dexie('GymTrackerDB');
db.version(1).stores({
  workouts: 'date'
});

let state = {
  year: new Date().getFullYear(),
  month: new Date().getMonth(),
  selectedDate: null,
  editingDate: null,
};

function dateKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

async function getWorkout(dateStr) {
  return (await db.workouts.get(dateStr)) || null;
}

async function setWorkout(dateStr, workout) {
  if (workout) {
    await db.workouts.put({ date: dateStr, ...workout });
  } else {
    await db.workouts.delete(dateStr);
  }
}

async function getMonthWorkouts(year, month) {
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  return db.workouts.where('date').startsWith(prefix).toArray();
}

function buildMonthLookup(workouts) {
  const map = {};
  workouts.forEach(w => { map[w.date] = w; });
  return map;
}

async function renderCalendar() {
  const { year, month } = state;
  const grid = document.getElementById('calendarGrid');
  const title = document.getElementById('monthTitle');

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  title.textContent = `${months[month]} ${year}`;

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();

  const offset = firstDay === 0 ? 6 : firstDay - 1;
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

  const cellDates = [];
  for (let i = 0; i < totalCells; i++) {
    if (i < offset) {
      cellDates.push(dateKey(year, month - 1, daysInPrev - offset + i + 1));
    } else if (i >= offset + daysInMonth) {
      cellDates.push(dateKey(year, month + 1, i - offset - daysInMonth + 1));
    } else {
      cellDates.push(dateKey(year, month, i - offset + 1));
    }
  }

  const results = await db.workouts.bulkGet(cellDates);
  const lookup = {};
  results.forEach((w, idx) => { if (w) lookup[cellDates[idx]] = w; });

  const today = new Date();
  const todayStr = dateKey(today.getFullYear(), today.getMonth(), today.getDate());

  grid.innerHTML = '';

  for (let i = 0; i < totalCells; i++) {
    const cell = document.createElement('div');
    cell.className = 'day-cell';

    let dayNum, dateStr, isOther = false;

    if (i < offset) {
      dayNum = daysInPrev - offset + i + 1;
      dateStr = dateKey(year, month - 1, dayNum);
      isOther = true;
    } else if (i >= offset + daysInMonth) {
      dayNum = i - offset - daysInMonth + 1;
      dateStr = dateKey(year, month + 1, dayNum);
      isOther = true;
    } else {
      dayNum = i - offset + 1;
      dateStr = dateKey(year, month, dayNum);
    }

    if (isOther) cell.classList.add('other-month');
    if (dateStr === todayStr) cell.classList.add('today');

    const workout = lookup[dateStr];
    if (workout) {
      cell.classList.add('has-workout');
      const dot = document.createElement('span');
      dot.className = `dot ${workout.type}`;
      cell.appendChild(dot);
    }

    const numSpan = document.createElement('span');
    numSpan.textContent = dayNum;
    cell.prepend(numSpan);

    cell.dataset.date = dateStr;
    cell.addEventListener('click', () => openDay(dateStr));
    grid.appendChild(cell);
  }

  await updateStats();
}

async function updateStats() {
  const { year, month } = state;
  const monthData = await getMonthWorkouts(year, month);

  let ptCount = 0;
  let workoutDays = 0;
  monthData.forEach(w => {
    if (w.type === 'pt') ptCount++;
    if (w.type !== 'rest') workoutDays++;
  });

  document.getElementById('ptCount').textContent = `PT: ${ptCount}/12`;
  document.getElementById('workoutCount').textContent = `Workouts: ${workoutDays}`;

  let streak = 0;
  const today = new Date();
  const streakDates = [];
  for (let d = 0; d < 365; d++) {
    const dt = new Date(today);
    dt.setDate(dt.getDate() - d);
    streakDates.push(dateKey(dt.getFullYear(), dt.getMonth(), dt.getDate()));
  }
  const results = await db.workouts.bulkGet(streakDates);
  for (const wk of results) {
    if (wk && wk.type !== 'rest') {
      streak++;
    } else {
      break;
    }
  }
  document.getElementById('streak').textContent = `Streak: ${streak}d`;
}

async function openDay(dateStr) {
  state.selectedDate = dateStr;
  const workout = await getWorkout(dateStr);
  const modal = document.getElementById('dayModal');
  const title = document.getElementById('dayModalTitle');

  const d = new Date(dateStr + 'T12:00:00');
  const opts = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  title.textContent = d.toLocaleDateString('en-US', opts);

  const detail = document.getElementById('dayDetail');
  const editBtn = document.getElementById('editDay');

  if (!workout) {
    detail.innerHTML = '<div class="empty-state">No workout logged for this day.<br>Tap ✎ to add one.</div>';
    editBtn.style.display = 'block';
    editBtn.onclick = () => { closeDayModal(); openEdit(dateStr); };
    modal.classList.remove('hidden');
    return;
  }

  let html = `<span class="type-badge ${workout.type}">`;
  const labels = { pt: 'PT Session', self: 'Self Training', rest: 'Rest Day' };
  html += workout.type === 'pt' && workout.ptSessionNumber
    ? `PT Session #${workout.ptSessionNumber}`
    : labels[workout.type] || 'Rest';
  html += '</span>';

  if (workout.exercises && workout.exercises.length > 0) {
    html += '<div class="exercises-list">';
    workout.exercises.forEach(ex => {
      html += `<div class="exercise-card"><h4>${escHtml(ex.name)}</h4>`;
      ex.sets.forEach((s, i) => {
        html += `<div class="set"><span>Set ${i + 1}:</span><span>${s.weight} kg × ${s.reps}</span></div>`;
      });
      html += '</div>';
    });
    html += '</div>';
  }

  if (workout.notes) {
    html += `<div class="notes-section">📝 ${escHtml(workout.notes)}</div>`;
  }

  detail.innerHTML = html;

  editBtn.onclick = () => { closeDayModal(); openEdit(dateStr); };
  modal.classList.remove('hidden');
}

function closeDayModal() {
  document.getElementById('dayModal').classList.add('hidden');
}

async function openEdit(dateStr) {
  state.editingDate = dateStr;
  const workout = await getWorkout(dateStr);
  const modal = document.getElementById('editModal');

  const d = new Date(dateStr + 'T12:00:00');
  const opts = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' };
  document.getElementById('editModalTitle').textContent = d.toLocaleDateString('en-US', opts);

  document.getElementById('dayType').value = workout ? workout.type : 'rest';
  document.getElementById('notes').value = (workout && workout.notes) || '';

  const deleteBtn = document.getElementById('deleteWorkout');
  deleteBtn.style.display = workout ? 'block' : 'none';

  togglePtSessionField();

  if (document.getElementById('dayType').value === 'pt') {
    await populatePtSessions();
    if (workout && workout.ptSessionNumber) {
      document.getElementById('ptSessionNumber').value = workout.ptSessionNumber;
    }
  }

  renderExercises((workout && workout.exercises) || []);
  modal.classList.remove('hidden');
}

function closeEditModal() {
  document.getElementById('editModal').classList.add('hidden');
  state.editingDate = null;
}

function togglePtSessionField() {
  const type = document.getElementById('dayType').value;
  const field = document.getElementById('ptSessionField');
  field.classList.toggle('hidden', type !== 'pt');
  const exField = document.getElementById('exercisesField');
  exField.classList.toggle('hidden', type === 'rest');
}

async function populatePtSessions() {
  const { year, month } = state;
  const select = document.getElementById('ptSessionNumber');
  const currentVal = select.value;

  const monthData = await getMonthWorkouts(year, month);
  const used = new Set();
  monthData.forEach(w => {
    if (w.date === state.editingDate) return;
    if (w.type === 'pt' && w.ptSessionNumber) {
      used.add(Number(w.ptSessionNumber));
    }
  });

  select.innerHTML = '<option value="">—</option>';
  for (let i = 1; i <= 12; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `Session #${i}`;
    if (used.has(i)) opt.textContent += ' (used)';
    select.appendChild(opt);
  }

  if (currentVal) select.value = currentVal;
}

function renderExercises(exercises) {
  const container = document.getElementById('exercisesContainer');
  container.innerHTML = '';

  if (!exercises || exercises.length === 0) {
    exercises = [{ name: '', sets: [{ weight: '', reps: '' }] }];
  }

  exercises.forEach((ex, ei) => {
    const entry = document.createElement('div');
    entry.className = 'exercise-entry';
    entry.dataset.index = ei;

    const header = document.createElement('div');
    header.className = 'exercise-header';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'Exercise name';
    nameInput.value = ex.name;
    nameInput.addEventListener('input', () => {
      exercises[ei].name = nameInput.value;
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'remove-exercise';
    removeBtn.textContent = '✕';
    removeBtn.addEventListener('click', () => {
      exercises.splice(ei, 1);
      renderExercises(exercises);
    });

    header.appendChild(nameInput);
    header.appendChild(removeBtn);
    entry.appendChild(header);

    const setsDiv = document.createElement('div');
    setsDiv.className = 'sets-container';

    ex.sets.forEach((set, si) => {
      const setRow = document.createElement('div');
      setRow.className = 'set-row';

      const weightInput = document.createElement('input');
      weightInput.type = 'number';
      weightInput.placeholder = 'kg';
      weightInput.value = set.weight;
      weightInput.min = '0';
      weightInput.step = '0.5';
      weightInput.addEventListener('input', () => {
        exercises[ei].sets[si].weight = weightInput.value;
      });

      const repsInput = document.createElement('input');
      repsInput.type = 'number';
      repsInput.placeholder = 'reps';
      repsInput.value = set.reps;
      repsInput.min = '0';
      repsInput.addEventListener('input', () => {
        exercises[ei].sets[si].reps = repsInput.value;
      });

      const label = document.createElement('span');
      label.textContent = '×';

      const removeSet = document.createElement('button');
      removeSet.type = 'button';
      removeSet.className = 'remove-set';
      removeSet.textContent = '✕';
      removeSet.addEventListener('click', () => {
        exercises[ei].sets.splice(si, 1);
        renderExercises(exercises);
      });

      setRow.appendChild(weightInput);
      setRow.appendChild(label);
      setRow.appendChild(repsInput);
      setRow.appendChild(removeSet);
      setsDiv.appendChild(setRow);
    });

    const addSetBtn = document.createElement('button');
    addSetBtn.type = 'button';
    addSetBtn.className = 'add-set-btn';
    addSetBtn.textContent = '+ Add set';
    addSetBtn.addEventListener('click', () => {
      exercises[ei].sets.push({ weight: '', reps: '' });
      renderExercises(exercises);
    });

    setsDiv.appendChild(addSetBtn);
    entry.appendChild(setsDiv);
    container.appendChild(entry);
  });
}

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Event listeners
document.getElementById('prevMonth').addEventListener('click', () => {
  state.month--;
  if (state.month < 0) { state.month = 11; state.year--; }
  renderCalendar();
});

document.getElementById('nextMonth').addEventListener('click', () => {
  state.month++;
  if (state.month > 11) { state.month = 0; state.year++; }
  renderCalendar();
});

document.getElementById('addWorkout').addEventListener('click', () => {
  const today = dateKey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  openEdit(today);
});

document.getElementById('closeDayModal').addEventListener('click', closeDayModal);
document.getElementById('closeEditModal').addEventListener('click', closeEditModal);
document.getElementById('cancelEdit').addEventListener('click', closeEditModal);

document.getElementById('dayType').addEventListener('change', async () => {
  togglePtSessionField();
  if (document.getElementById('dayType').value === 'pt') {
    await populatePtSessions();
  }
});

document.getElementById('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const dateStr = state.editingDate;
  if (!dateStr) return;

  const type = document.getElementById('dayType').value;
  const notes = document.getElementById('notes').value;

  if (type === 'rest') {
    await setWorkout(dateStr, { type: 'rest', exercises: [], notes });
    closeEditModal();
    renderCalendar();
    return;
  }

  const exercises = [];
  const containers = document.querySelectorAll('.exercise-entry');
  containers.forEach(container => {
    const name = container.querySelector('input[type="text"]').value.trim();
    if (!name) return;
    const sets = [];
    container.querySelectorAll('.set-row').forEach(row => {
      const inputs = row.querySelectorAll('input[type="number"]');
      if (inputs.length >= 2) {
        const weight = inputs[0].value;
        const reps = inputs[1].value;
        if (weight !== '' && reps !== '') {
          sets.push({ weight: Number(weight), reps: Number(reps) });
        }
      }
    });
    if (sets.length > 0) {
      exercises.push({ name, sets });
    }
  });

  const workout = { type, exercises, notes };
  if (type === 'pt') {
    const sn = document.getElementById('ptSessionNumber').value;
    if (sn) workout.ptSessionNumber = Number(sn);
  }

  await setWorkout(dateStr, workout);
  closeEditModal();
  renderCalendar();
});

document.getElementById('deleteWorkout').addEventListener('click', async () => {
  if (!confirm('Delete this workout?')) return;
  const dateStr = state.editingDate;
  if (dateStr) {
    await setWorkout(dateStr, null);
    closeEditModal();
    renderCalendar();
  }
});

document.getElementById('addExercise').addEventListener('click', () => {
  const containers = document.querySelectorAll('.exercise-entry');
  const exercises = [];
  containers.forEach(c => {
    const name = c.querySelector('input[type="text"]').value.trim();
    const sets = [];
    c.querySelectorAll('.set-row').forEach(row => {
      const inputs = row.querySelectorAll('input[type="number"]');
      if (inputs.length >= 2) {
        sets.push({ weight: inputs[0].value, reps: inputs[1].value });
      }
    });
    exercises.push({ name, sets });
  });
  exercises.push({ name: '', sets: [{ weight: '', reps: '' }] });
  renderExercises(exercises);
});

// Close modals on overlay click
document.getElementById('dayModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeDayModal();
});
document.getElementById('editModal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeEditModal();
});

// Init
renderCalendar();
