import { request } from './api';

export type Employee = {
  id: string;
  name: string;
  username: string;
  jobTitle: string | null;
  departmentId: string | null;
  directManagerUserId: string | null;
  status: string;
};

type Department = { id: string; name: string };
export type EmployeeDirectory = { employees: Employee[]; departments: Department[] };

function readEmployee(value: Partial<Employee> | null): Employee {
  if (typeof value?.id !== 'string' || typeof value.name !== 'string' ||
      typeof value.username !== 'string' || typeof value.status !== 'string') {
    throw new Error('Invalid Workspace employee');
  }
  return {
    id: value.id, name: value.name, username: value.username, status: value.status,
    jobTitle: typeof value.jobTitle === 'string' ? value.jobTitle : null,
    departmentId: typeof value.departmentId === 'string' ? value.departmentId : null,
    directManagerUserId: typeof value.directManagerUserId === 'string' ? value.directManagerUserId : null,
  };
}

export function loadEmployees(origin: string, token: string): Promise<EmployeeDirectory> {
  return request(origin, '/directory', { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const data = await response.json();
    if (!Array.isArray(data?.employees) || !Array.isArray(data.departments)) {
      throw new Error('Invalid Workspace directory');
    }
    const departments = data.departments.map((item: Partial<Department> | null): Department => {
      if (typeof item?.id !== 'string' || typeof item.name !== 'string') {
        throw new Error('Invalid Workspace department');
      }
      return { id: item.id, name: item.name };
    });
    return { employees: data.employees.map(readEmployee), departments };
  });
}
